"""Read-only statistics checks against a running seeded stack."""
import base64
import json
import os
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

base = os.environ.get('SMOKE_URL', 'http://127.0.0.1:8080').rstrip('/')
auth = 'Basic ' + base64.b64encode((os.environ['STAFF_USERNAME'] + ':' + os.environ['STAFF_PASSWORD']).encode()).decode()

def get(path, expected=200, private=True):
    try:
        r = urlopen(Request(base + '/api' + path, headers={'Authorization': auth} if private else {}), timeout=30)
    except HTTPError as error:
        r = error
    with r:
        assert r.status == expected, (path, r.status)
        if expected == 200 and path.startswith('/statistics'):
            assert r.headers.get('Cache-Control') == 'no-store'
        return json.loads(r.read())

get('/statistics', 401, False)
report = get('/statistics')
inventory = report['inventory']
for interval in ['day', 'week', 'month', 'quarter', 'year']:
    for role in ['', 'student', 'teacher']:
        data = get('/statistics?' + urlencode({'interval': interval, 'role': role}))
        summary = data['summary']
        assert sum(p.get('checkouts', 0) for p in data['series']) == summary.get('checkouts', 0)
        assert sum(p.get('returns', 0) for p in data['series']) == summary.get('returns', 0)
        assert sum(r.get('checkouts', 0) for r in data.get('roles', [])) == summary.get('checkouts', 0)
        assert sum(w.get('checkouts', 0) for w in data['weekdays']) == summary.get('checkouts', 0)
        assert summary.get('active_borrowers', 0) <= summary.get('eligible_borrowers', 0)
        assert data['inventory'] == inventory

books = get('/books?limit=1').get('books', [])
if books:
    book = get('/statistics?' + urlencode({'book_id': books[0]['id']}))
    assert book['book']['id'] == books[0]['id'] and book['inventory']['titles'] == 1

for query in ['interval=invalid', 'role=admin', 'book_id=invalid', 'from_date=2026-02-30',
              'from_date=2000-01-01&interval=year', 'from_date=2026-12-09&to_date=2026-12-01', 'to_date=9999-01-01']:
    get('/statistics?' + query, 400)
get('/statistics?book_id=00000000-0000-4000-8000-000000000000', 404)
print('Statistics: all five intervals, role reconciliation, book details, inventory scope, validation and staff authorization passed.')
