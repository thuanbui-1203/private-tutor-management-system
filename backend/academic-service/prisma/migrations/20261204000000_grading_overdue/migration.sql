-- docs/11 §5 (S4): homework still ungraded 7 days after its due date is a Tutor violation;
-- HomeworkGradingOverdue is published once per homework, remembered here.
ALTER TABLE "assignments" ADD COLUMN "grading_overdue_at" TIMESTAMPTZ(6);
