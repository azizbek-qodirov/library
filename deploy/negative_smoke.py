#!/usr/bin/env python3
"""Negative API and concurrent inventory regression checks.

Run only against an isolated installation; creates temporary borrower/catalog/loan
records and removes them in finally. Requires staff credentials in environment.
SMTP should be a local test inbox accepting @example.test, or disabled.
"""
import base64, concurrent.futures, json, os, sys
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from urllib.parse import urlencode
from uuid import uuid4
from datetime import datetime, timedelta, timezone
if os.environ.get('QA_ALLOW_WRITES') != '1':
    raise SystemExit('Use a disposable test installation and set QA_ALLOW_WRITES=1. This suite creates and deletes test records.')
root = Path(os.environ.get('QA_RESULTS_DIR', 'qa-results'))
root.mkdir(parents=True, exist_ok=True)
values = os.environ
if not values.get('STAFF_USERNAME') or not values.get('STAFF_PASSWORD'):
    raise SystemExit('Set STAFF_USERNAME and STAFF_PASSWORD.')
base = os.environ.get('SMOKE_URL', 'http://127.0.0.1:8080').rstrip('/') + '/api'
auth = 'Basic ' + base64.b64encode((values['STAFF_USERNAME'] + ':' + values['STAFF_PASSWORD']).encode()).decode()
prefix = 'QA edge ' + uuid4().hex[:9]
checks = []
records = []

def req(path, method='GET', data=None, staff=True, headers=None):
    h = {'Authorization': auth} if staff else {}
    h.update(headers or {})
    if isinstance(data, dict):
        data = json.dumps(data).encode()
        h.setdefault('Content-Type', 'application/json')
    try:
        r = urlopen(Request(base + path, method=method, data=data, headers=h), timeout=30)
    except HTTPError as e:
        r = e
    with r:
        body = r.read()
        kind = r.headers.get_content_type()
        result = json.loads(body) if body and kind == 'application/json' else body
        return (r.status, result)

def check(name, code, allowed, details=None):
    passed = code in allowed
    checks.append(dict(name=name, status='passed' if passed else 'failed', actual=code, expected=allowed, details=details))
    return passed

def created(kind, data):
    code, out = req('/' + kind, 'POST', data)
    assert code == 201, (kind, code, out)
    if out.get(kind, {}).get('id'):
        id = out[kind]['id']
    else:
        plural = {'user': 'users', 'book': 'books'}[kind]
        _, page = req('/' + plural + '?' + urlencode({'search': prefix, 'limit': 100}))
        id = next((x['id'] for x in page[plural] if (x.get('email') == data.get('email') if kind == 'user' else x['title'] == data['title'])))
    records.append((kind, id))
    return id

def cleanup():
    for kind, id in reversed(records):
        if kind == 'borrowing':
            req('/borrowing/' + id + '/return', 'POST')
        req('/' + kind + '/' + id, 'DELETE')

def remember_loans(book_id):
    _, page = req('/borrowings?' + urlencode({'search': prefix, 'limit': 100}))
    for entry in page.get('borrowings', []):
        record = ('borrowing', entry['id'])
        if entry['book']['id'] == book_id and record not in records:
            records.append(record)
try:
    for path, method in [('/users', 'GET'), ('/borrowings', 'GET'), ('/files', 'GET'), ('/user', 'POST'), ('/book', 'POST'), ('/author/' + str(uuid4()), 'PUT'), ('/book/' + str(uuid4()), 'DELETE'), ('/user/' + str(uuid4()) + '/invite', 'POST')]:
        code, out = req(path, method, {} if method in ['POST', 'PUT'] else None, False)
        check('anonymous denied ' + method + ' ' + path.split('/')[1], code, [401])
    for data in [{'full_name': '   ', 'role': 'student'}, {'full_name': prefix, 'role': 'librarian'}, {'full_name': prefix, 'role': 'teacher', 'email': 'a@example.test\r\nBcc:x@example.test'}, {'full_name': prefix, 'role': 'student', 'phone': '123abc'}, {'full_name': 'x' * 257, 'role': 'student'}]:
        code, out = req('/user', 'POST', data)
        check('invalid borrower rejected ' + str(len(checks)), code, [400])
    for path in ['/books?limit=1.1', '/books?offset=9999999999999999999999999999999', '/books?author_ids=invalid', '/borrowings?due_date=2026-02-30', '/files?limit=-1']:
        code, out = req(path)
        check('invalid filter ' + path, code, [400])
    code, out = req('/books?' + urlencode({'search': "'; DROP TABLE users; --"}))
    check('SQL search is parameterized', code, [200])
    assert out.get('total_count', 0) == 0
    for field in [dict(title='  ', page_count=10), dict(title=prefix, page_count=-2), dict(title=prefix, page_count=10, total_copies=-1), dict(title=prefix, page_count=10, publication_year=10000), dict(title=prefix, page_count=10, published_date='2026-02-30'), dict(title=prefix, page_count=2147483648), dict(title=prefix, page_count=10, total_copies=2147483647)]:
        code, out = req('/book', 'POST', field)
        check('invalid book rejected ' + str(len(checks)), code, [400])
    for kind in ['author', 'publisher', 'category']:
        code, out = req('/' + kind, 'POST', {'name': '\t '})
        check(kind + ' blank name rejected', code, [400])
    tomorrow = (datetime.now(timezone(timedelta(hours=5))).date() + timedelta(days=1)).isoformat()
    code, out = req('/author', 'POST', {'name': prefix + ' future birth', 'birth_date': tomorrow})
    check('future author birth date rejected', code, [400])
    if code == 201:
        records.append(('author', out['author']['id']))
    author = created('author', {'name': prefix + ' valid author', 'birth_date': '1980-01-01'})
    code, out = req('/author/' + author, 'PUT', {'name': prefix + ' changed author', 'birth_date': tomorrow})
    check('future author birth date edit rejected', code, [400])
    code, out = req('/author/' + author)
    check('rejected author edit preserves existing fields', 200 if out.get('birth_date') == '1980-01-01' and out.get('name') == prefix + ' valid author' else 500, [200])
    for blob, name in [(b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'script.png'), (b'\x89PNG\r\n\x1a\n', 'truncated.png')]:
        boundary = 'qa-boundary'
        data = f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n'.encode() + blob + f'\r\n--{boundary}--\r\n'.encode()
        code, out = req('/file', 'POST', data, headers={'Content-Type': 'multipart/form-data; boundary=' + boundary})
        check('reject invalid cover ' + name, code, [400])
        if code == 201:
            records.append(('file', out['id']))
    u = created('user', dict(full_name=prefix + ' borrower', role='teacher', email='qa-edge-' + uuid4().hex[:8] + '@example.test'))
    data = dict(title=prefix + ' physical copy', page_count=10, total_copies=1)
    book = created('book', data)
    today = datetime.now(timezone(timedelta(hours=5))).date()
    loan = dict(book_id=book, user_id=u, from_date=(today - timedelta(days=2)).isoformat(), due_date=(today + timedelta(days=14)).isoformat())
    code, out = req('/borrowing', 'POST', {**loan, 'from_date': tomorrow, 'due_date': tomorrow})
    check('future checkout rejected', code, [400])
    if code == 201:
        _, page = req('/borrowings?' + urlencode({'search': prefix, 'limit': 100}))
        id = next((x['id'] for x in page['borrowings'] if x['book']['id'] == book))
        req('/borrowing/' + id + '/return', 'POST')
        req('/borrowing/' + id, 'DELETE')

    def attempt(_):
        return req('/borrowing', 'POST', {**loan, 'request_id': str(uuid4())})[0]
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        codes = list(pool.map(attempt, range(12)))
    check('last-copy concurrent checkout admits exactly one', 200 if codes.count(201) == 1 and codes.count(409) == 11 else 500, [200], dict(statuses=codes))
    _, page = req('/borrowings?' + urlencode({'search': prefix, 'limit': 100}))
    active = next((x for x in page['borrowings'] if x['book']['id'] == book))
    id = active['id']
    records.append(('borrowing', id))
    other_book = created('book', dict(title=prefix + ' another title', page_count=100, total_copies=2))
    code, out = req('/borrowing', 'POST', {**loan, 'book_id': other_book})
    check('one active book across different titles', code, [409])
    check('borrower limit has a stable translatable error code', 200 if isinstance(out, dict) and out.get('code') == 'borrower_limit_reached' else 500, [200])
    if code == 201:
        remember_loans(other_book)
    for kind, identifier in [('user', u), ('book', book)]:
        code, out = req('/' + kind + '/' + identifier, 'DELETE')
        check('cannot delete ' + kind + ' with loan history', code, [409])
    code, out = req('/book/' + book, 'PUT', {**data, 'total_copies': 0})
    check('cannot reduce stock below outstanding loans', code, [409])
    code, out = req('/borrowing/' + id, 'PUT', dict(from_date=loan['from_date'], due_date=loan['due_date'], status='returned', returned_at=tomorrow))
    check('future return rejected', code, [400])
    if code == 200:
        code, _ = req('/borrowing/' + id, 'PUT', dict(from_date=loan['from_date'], due_date=loan['due_date'], status='borrowed'))
        check('returned loan cannot be reopened', code, [409])
    else:
        code, _ = req('/borrowing/' + id + '/lost', 'POST')
        check('mark lost', code, [204])
        code, _ = req('/borrowing', 'POST', {**loan, 'book_id': other_book})
        check('lost book occupies borrower allowance', code, [409])
        if code == 201:
            remember_loans(other_book)
        code, _ = req('/borrowing/' + id, 'PUT', dict(from_date=loan['from_date'], due_date=loan['due_date'], status='borrowed'))
        check('lost loan cannot be reopened', code, [409])
    req('/borrowing/' + id + '/return', 'POST')
    for _ in range(2):
        code, _ = req('/borrowing/' + id + '/return', 'POST')
        check('repeated return idempotent ' + str(_), code, [204])
    _, state = req('/book/' + book)
    check('copy availability never double-increments', 200 if state['available_copies'] == 1 else 500, [200])
    code, _ = req('/borrowing', 'POST', {**loan, 'book_id': other_book})
    check('returning the first book permits another title', code, [201])
    if code == 201:
        remember_loans(other_book)
    for token in ['', 'guess', "' OR '1'='1", 'A' * 43]:
        code, _ = req('/reader/setup/check', 'POST', {'token': token}, False)
        check('invalid setup token rejected ' + str(len(token)), code, [401])
    code, _ = req('/reader/access', 'POST', {'email': 'missing@example.test'}, False, {'Origin': 'https://evil.example'})
    check('cross-origin account mutation rejected', code, [403])
    code, _ = req('/reader/access', 'POST', b'email=x@example.test', False, {'Content-Type': 'application/x-www-form-urlencoded'})
    check('form CSRF rejected', code, [415])
    code, _ = req('/reader/me', staff=False)
    check('anonymous profile private', code, [401])
    code, _ = req('/reader/register', 'POST', {'email': 'x@example.test'}, False)
    check('no public self-registration route', code, [404])
finally:
    cleanup()
    (root / 'edge-results.json').write_text(json.dumps({'checks': checks, 'passed': sum((x['status'] == 'passed' for x in checks)), 'failed': sum((x['status'] == 'failed' for x in checks))}, indent=2))
for item in checks:
    if item['status'] == 'failed':
        print('FAILED:', item['name'], item['actual'], 'expected', item['expected'])
print('Edge checks:', len(checks), 'passed:', sum((x['status'] == 'passed' for x in checks)), 'failed:', sum((x['status'] == 'failed' for x in checks)))
if any((x['status'] == 'failed' for x in checks)):
    raise SystemExit(1)
