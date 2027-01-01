-- UI rollout only. This table never grants a user or role any permissions.
CREATE TABLE IF NOT EXISTS staff_editor_release (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 pilot uuid,
 CHECK (NOT enabled OR pilot IS NULL)
);
INSERT INTO staff_editor_release(singleton) VALUES (true) ON CONFLICT DO NOTHING;
