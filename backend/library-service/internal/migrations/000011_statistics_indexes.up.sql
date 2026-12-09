CREATE INDEX borrowings_statistics_checkout_idx ON borrowings(from_date, user_id, book_id);
CREATE INDEX borrowings_statistics_return_idx ON borrowings(returned_at) WHERE returned_at IS NOT NULL;
CREATE INDEX users_statistics_created_idx ON users(created_at);
