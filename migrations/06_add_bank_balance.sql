-- The balance a person copied from their bank, and the day it was true.
-- It is entered by hand or read from a statement file. NULL means none is saved.
ALTER TABLE users
  ADD COLUMN bank_balance NUMERIC(12, 2),
  ADD COLUMN bank_balance_date DATE,
  ADD CONSTRAINT users_bank_balance_complete
    CHECK ((bank_balance IS NULL) = (bank_balance_date IS NULL));
