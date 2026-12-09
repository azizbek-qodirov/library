package repo

import (
	"context"
	"database/sql"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "library/internal/pkg/genproto"
	"time"
)

type StatisticsRepo struct{ db *sql.DB }

func NewStatisticsRepo(db *sql.DB) *StatisticsRepo { return &StatisticsRepo{db: db} }
func (r *StatisticsRepo) Get(ctx context.Context, req *pb.StatisticsReq, today time.Time) (*pb.StatisticsRes, error) {
	// One statement gives every panel the same PostgreSQL snapshot. Loan aggregates
	// are computed before category/group joins, avoiding multiplied circulation counts.
	result, err := readJSON[pb.StatisticsRes](r.db.QueryRowContext(ctx, statisticsSQL, req.FromDate, req.ToDate, req.Role, req.BookId, req.Interval, today.Format(time.DateOnly)))
	if err == nil && req.BookId != "" && result.Book == nil {
		return nil, status.Error(codes.NotFound, "book not found")
	}
	return result, err
}

const statisticsSQL = `WITH
p AS (SELECT $1::date AS start, $2::date AS finish, $6::date AS today,
 $1::date-($2::date-$1::date+1) AS previous_start, $1::date-1 AS previous_finish),
scoped AS MATERIALIZED (
 SELECT l.book_id,l.user_id,l.from_date,l.returned_at,l.status,u.role,coalesce(nullif(btrim(u.group_name),''),'') AS group_name,
 coalesce(l.extension_date,l.due_date) AS deadline
 FROM borrowings l JOIN users u ON u.id=l.user_id
 WHERE ($3='' OR u.role::text=$3) AND ($4='' OR l.book_id=NULLIF($4,'')::uuid)),
loans AS MATERIALIZED (SELECT s.* FROM scoped s,p WHERE from_date BETWEEN p.start AND p.finish),
returns AS MATERIALIZED (SELECT s.* FROM scoped s,p WHERE status='returned' AND returned_at BETWEEN p.start AND p.finish),
previous AS (SELECT s.* FROM scoped s,p WHERE from_date BETWEEN p.previous_start AND p.previous_finish),
live AS MATERIALIZED (SELECT * FROM scoped WHERE status IN ('borrowed','lost')),
eligible AS MATERIALIZED (
 SELECT u.*, (u.created_at AT TIME ZONE current_setting('TimeZone') AT TIME ZONE 'Asia/Tashkent')::date AS registered_date,
 coalesce(nullif(btrim(u.group_name),''),'') AS cohort FROM users u,p
 WHERE ($3='' OR u.role::text=$3) AND (
 (u.created_at AT TIME ZONE current_setting('TimeZone') AT TIME ZONE 'Asia/Tashkent')::date<=p.finish
 OR EXISTS(SELECT 1 FROM borrowings l WHERE l.user_id=u.id AND l.from_date<=p.finish))),
catalog AS MATERIALIZED (SELECT * FROM books WHERE $4='' OR id=NULLIF($4,'')::uuid),
inventory_loans AS (SELECT l.* FROM borrowings l JOIN catalog b ON b.id=l.book_id WHERE l.status IN ('borrowed','lost')),
book_counts AS (SELECT book_id,count(*) AS checkouts,count(DISTINCT user_id) AS borrowers,
 count(*) FILTER(WHERE role='student') AS student_checkouts,count(*) FILTER(WHERE role='teacher') AS teacher_checkouts FROM loans GROUP BY book_id),
book_history AS (SELECT book_id,min(from_date) AS first_checkout,max(from_date) AS last_checkout FROM scoped GROUP BY book_id),
book_overdue AS (SELECT book_id,count(*) AS overdue FROM live,p WHERE status='borrowed' AND deadline<p.today GROUP BY book_id),
ranked AS MATERIALIZED (SELECT b.id,b.title,coalesce(b.isbn,'') AS isbn,b.total_copies AS copies,b.available_copies AS available,
 coalesce(c.checkouts,0) AS checkouts,coalesce(c.borrowers,0) AS borrowers,coalesce(c.student_checkouts,0) AS student_checkouts,
 coalesce(c.teacher_checkouts,0) AS teacher_checkouts,coalesce(o.overdue,0) AS overdue,
 coalesce(h.last_checkout::text,'') AS last_checkout,b.is_reference_only,
 (b.created_at AT TIME ZONE current_setting('TimeZone') AT TIME ZONE 'Asia/Tashkent')::date AS added_date
 FROM catalog b LEFT JOIN book_counts c ON c.book_id=b.id LEFT JOIN book_history h ON h.book_id=b.id LEFT JOIN book_overdue o ON o.book_id=b.id),
buckets AS (SELECT generate_series(date_trunc($5,p.start::timestamp),date_trunc($5,p.finish::timestamp),
 CASE $5 WHEN 'day' THEN interval '1 day' WHEN 'week' THEN interval '1 week' WHEN 'month' THEN interval '1 month'
 WHEN 'quarter' THEN interval '3 months' ELSE interval '1 year' END)::date AS period FROM p),
loan_buckets AS (SELECT date_trunc($5,from_date::timestamp)::date AS period,count(*) AS checkouts,count(DISTINCT user_id) AS borrowers,
 count(*) FILTER(WHERE role='student') AS student_checkouts,count(*) FILTER(WHERE role='teacher') AS teacher_checkouts FROM loans GROUP BY 1),
return_buckets AS (SELECT date_trunc($5,returned_at::timestamp)::date AS period,count(*) AS returns FROM returns GROUP BY 1),
registration_buckets AS (SELECT date_trunc($5,registered_date::timestamp)::date AS period,count(*) AS new_borrowers FROM eligible,p WHERE registered_date BETWEEN p.start AND p.finish GROUP BY 1),
series AS (SELECT b.period::text,coalesce(l.checkouts,0) AS checkouts,coalesce(l.borrowers,0) AS borrowers,
 coalesce(l.student_checkouts,0) AS student_checkouts,coalesce(l.teacher_checkouts,0) AS teacher_checkouts,
 coalesce(r.returns,0) AS returns,coalesce(n.new_borrowers,0) AS new_borrowers
 FROM buckets b LEFT JOIN loan_buckets l USING(period) LEFT JOIN return_buckets r USING(period) LEFT JOIN registration_buckets n USING(period)),
roles AS (SELECT role,
 (SELECT count(*) FROM eligible u WHERE u.role::text=x.role) AS registered,
 (SELECT count(DISTINCT user_id) FROM loans WHERE role::text=x.role) AS active_borrowers,
 (SELECT count(*) FROM loans WHERE role::text=x.role) AS checkouts,
 (SELECT count(*) FROM returns WHERE role::text=x.role) AS returns,
 (SELECT count(*) FROM live,p WHERE role::text=x.role AND status='borrowed' AND deadline<p.today) AS overdue,
 (SELECT count(*) FROM live WHERE role::text=x.role AND status='lost') AS lost
 FROM (VALUES('student'),('teacher')) x(role) WHERE $3='' OR x.role=$3),
cohorts AS (SELECT cohort AS name,count(*) AS registered FROM eligible GROUP BY cohort),
cohort_loans AS (SELECT group_name AS name,count(*) AS checkouts,count(DISTINCT user_id) AS borrowers FROM loans GROUP BY group_name),
groups AS (SELECT c.name,c.registered,coalesce(l.checkouts,0) AS checkouts,coalesce(l.borrowers,0) AS borrowers FROM cohorts c LEFT JOIN cohort_loans l USING(name) ORDER BY checkouts DESC,borrowers DESC,c.name LIMIT 10),
categories AS (SELECT c.id,c.name,count(*) AS checkouts,count(DISTINCT l.user_id) AS borrowers FROM loans l JOIN book_categories bc ON bc.book_id=l.book_id JOIN categories c ON c.id=bc.category_id GROUP BY c.id,c.name ORDER BY checkouts DESC,c.name,c.id LIMIT 10),
ages AS (SELECT x.band,(SELECT count(*) FROM live,p WHERE status='borrowed' AND p.today-deadline BETWEEN x.low AND x.high) AS count
 FROM (VALUES('1-7',1,7),('8-30',8,30),('31-90',31,90),('91+',91,2147483647)) x(band,low,high)),
weekdays AS (SELECT d.day,(SELECT count(*) FROM loans WHERE extract(isodow FROM from_date)=d.day) AS checkouts FROM generate_series(1,7) d(day))
SELECT jsonb_build_object(
 'from_date',p.start,'to_date',p.finish,'previous_from_date',p.previous_start,'previous_to_date',p.previous_finish,'today',p.today,'interval',$5::text,
 'summary',jsonb_build_object(
 'checkouts',(SELECT count(*) FROM loans),'returns',(SELECT count(*) FROM returns),
 'active_borrowers',(SELECT count(DISTINCT user_id) FROM loans),'unique_titles',(SELECT count(DISTINCT book_id) FROM loans),
 'new_borrowers',(SELECT count(*) FROM eligible WHERE registered_date BETWEEN p.start AND p.finish),
 'eligible_borrowers',(SELECT count(*) FROM eligible),'repeat_borrowers',(SELECT count(*) FROM (SELECT user_id FROM loans GROUP BY user_id HAVING count(*)>1) x),
 'previous_checkouts',(SELECT count(*) FROM previous),'previous_returns',(SELECT count(*) FROM scoped WHERE status='returned' AND returned_at BETWEEN p.previous_start AND p.previous_finish),
 'previous_active_borrowers',(SELECT count(DISTINCT user_id) FROM previous),
 'on_time_returns',(SELECT count(*) FROM returns WHERE returned_at<=deadline),'late_returns',(SELECT count(*) FROM returns WHERE returned_at>deadline),
 'average_loan_days',coalesce((SELECT avg(greatest(returned_at-from_date,0)) FROM returns),0),
 'median_loan_days',coalesce((SELECT percentile_cont(0.5) WITHIN GROUP(ORDER BY greatest(returned_at-from_date,0)) FROM returns),0),
 'average_late_days',coalesce((SELECT avg(returned_at-deadline) FROM returns WHERE returned_at>deadline),0),
 'borrowed_now',(SELECT count(*) FROM live WHERE status='borrowed'),'lost_now',(SELECT count(*) FROM live WHERE status='lost'),
 'overdue_now',(SELECT count(*) FROM live WHERE status='borrowed' AND deadline<p.today),
 'due_soon',(SELECT count(*) FROM live WHERE status='borrowed' AND deadline BETWEEN p.today AND p.today+7),
 'longest_overdue_days',coalesce((SELECT max(p.today-deadline) FROM live WHERE status='borrowed' AND deadline<p.today),0),
 'quiet_titles',(SELECT count(*) FROM ranked WHERE checkouts=0 AND NOT coalesce(is_reference_only,false) AND added_date<=p.finish),
 'undated_returns',(SELECT count(*) FROM scoped WHERE status='returned' AND returned_at IS NULL AND from_date<=p.finish)),
 'inventory',jsonb_build_object('titles',(SELECT count(*) FROM catalog),'copies',coalesce((SELECT sum(total_copies) FROM catalog),0),
 'available',coalesce((SELECT sum(available_copies) FROM catalog),0),'reference_copies',coalesce((SELECT sum(total_copies) FROM catalog WHERE is_reference_only),0),
 'borrowed',(SELECT count(*) FROM inventory_loans WHERE status='borrowed'),'lost',(SELECT count(*) FROM inventory_loans WHERE status='lost'),
 'unavailable_titles',(SELECT count(*) FROM catalog WHERE available_copies=0 AND total_copies>0 AND NOT coalesce(is_reference_only,false))),
 'series',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.period) FROM series s),'[]'::jsonb),
 'roles',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.role) FROM roles r),'[]'::jsonb),
 'popular_books',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.checkouts DESC,x.borrowers DESC,x.title,x.id) FROM (SELECT * FROM ranked WHERE checkouts>0 ORDER BY checkouts DESC,borrowers DESC,title,id LIMIT 10) x),'[]'::jsonb),
 'quiet_books',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.last_checkout,x.title,x.id) FROM (SELECT * FROM ranked WHERE checkouts=0 AND NOT coalesce(is_reference_only,false) AND added_date<=p.finish ORDER BY last_checkout,title,id LIMIT 10) x),'[]'::jsonb),
 'groups',coalesce((SELECT jsonb_agg(to_jsonb(g) ORDER BY g.checkouts DESC,g.borrowers DESC,g.name) FROM groups g),'[]'::jsonb),
 'categories',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.checkouts DESC,c.name,c.id) FROM categories c),'[]'::jsonb),
 'overdue_age',(SELECT jsonb_agg(to_jsonb(a) ORDER BY array_position(ARRAY['1-7','8-30','31-90','91+'],a.band)) FROM ages a),
 'weekdays',(SELECT jsonb_agg(to_jsonb(d) ORDER BY d.day) FROM weekdays d),
 'book',(SELECT jsonb_build_object('id',b.id,'title',b.title,'isbn',coalesce(b.isbn,''),
 'checkouts',(SELECT count(*) FROM scoped),'borrowers',(SELECT count(DISTINCT user_id) FROM scoped),
 'student_checkouts',(SELECT count(*) FROM scoped WHERE role='student'),'teacher_checkouts',(SELECT count(*) FROM scoped WHERE role='teacher'),
 'first_checkout',coalesce((SELECT min(from_date)::text FROM scoped),''),'last_checkout',coalesce((SELECT max(from_date)::text FROM scoped),'')
 ) FROM catalog b WHERE $4<>'' AND b.id=NULLIF($4,'')::uuid)
) FROM p`
