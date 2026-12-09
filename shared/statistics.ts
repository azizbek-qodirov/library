// Aggregate API fields can be omitted when protobuf values are zero.
export interface StatisticsSummary {
  checkouts?: number; returns?: number; active_borrowers?: number; unique_titles?: number;
  new_borrowers?: number; eligible_borrowers?: number; repeat_borrowers?: number;
  previous_checkouts?: number; previous_returns?: number; previous_active_borrowers?: number;
  on_time_returns?: number; late_returns?: number; average_loan_days?: number; median_loan_days?: number;
  average_late_days?: number; borrowed_now?: number; lost_now?: number; overdue_now?: number;
  due_soon?: number; longest_overdue_days?: number; quiet_titles?: number; undated_returns?: number;
}
export interface StatisticsInventory {
  titles?: number; copies?: number; available?: number; borrowed?: number; lost?: number;
  reference_copies?: number; unavailable_titles?: number;
}
export interface StatisticsPoint {
  period: string; checkouts?: number; returns?: number; borrowers?: number;
  student_checkouts?: number; teacher_checkouts?: number; new_borrowers?: number;
}
export interface StatisticsRole {
  role: 'student' | 'teacher'; registered?: number; active_borrowers?: number;
  checkouts?: number; returns?: number; overdue?: number; lost?: number;
}
export interface StatisticsBook {
  id: string; title: string; isbn?: string; checkouts?: number; borrowers?: number;
  student_checkouts?: number; teacher_checkouts?: number; available?: number; copies?: number;
  overdue?: number; last_checkout?: string;
}
export interface StatisticsBookLifetime extends StatisticsBook { first_checkout?: string }
export interface StatisticsGroup { name?: string; registered?: number; borrowers?: number; checkouts?: number }
export interface StatisticsCategory { id: string; name: string; checkouts?: number; borrowers?: number }
export interface Statistics {
  from_date: string; to_date: string; previous_from_date: string; previous_to_date: string; today: string;
  interval: string; summary: StatisticsSummary; inventory: StatisticsInventory;
  series?: StatisticsPoint[]; roles?: StatisticsRole[]; popular_books?: StatisticsBook[]; quiet_books?: StatisticsBook[];
  groups?: StatisticsGroup[]; categories?: StatisticsCategory[];
  overdue_age?: { band: string; count?: number }[]; weekdays?: { day: number; checkouts?: number }[];
  book?: StatisticsBookLifetime;
}
