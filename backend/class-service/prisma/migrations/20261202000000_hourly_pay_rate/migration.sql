-- docs/11 §1 (S2): a match's pay_rate is now VND per HOUR for the Class the Student joins, no
-- longer VND per session for the trial. The amounts entered before were per session and have
-- already become the trial Classes' rates in billing, so they are cleared: a live proposal
-- follows the Tutor's rank until an Admin types an hourly rate again.
UPDATE learning_matches SET pay_rate = NULL, pay_rate_set_by = NULL WHERE pay_rate IS NOT NULL;
