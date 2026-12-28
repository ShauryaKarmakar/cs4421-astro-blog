-- What a person has invested, as they enter it. Prices are never fetched.
CREATE TABLE investments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 100),
  type TEXT NOT NULL CHECK (btrim(type) <> '' AND char_length(type) <= 50),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_investments_user ON investments (user_id);

-- One row per investment per day it was updated. The latest row is the current value.
-- "invested" is everything put in up to that day.
CREATE TABLE investment_values (
  investment_id UUID NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
  value_date DATE NOT NULL,
  invested NUMERIC(12, 2) NOT NULL CHECK (invested >= 0),
  value NUMERIC(12, 2) NOT NULL CHECK (value >= 0),
  PRIMARY KEY (investment_id, value_date)
);
