-- A fighter who leaves during a game loses it (organizer test, 3 December).
-- Each attempt keeps the helper instance each fighter claimed from when it
-- was permitted, when the bridge looks at who is still there after a game
-- broke mid-battle, and who left. The match's room keeps the score its
-- binding carries, set when a game is decided outside the room (a left game)
-- or the room is replaced, so the room plays on from it.
ALTER TABLE attempts ADD COLUMN instances TEXT;
ALTER TABLE attempts ADD COLUMN left_check_at INTEGER;
ALTER TABLE attempts ADD COLUMN left_by TEXT;
ALTER TABLE match_rooms ADD COLUMN bound_wins_p1 INTEGER;
ALTER TABLE match_rooms ADD COLUMN bound_wins_p2 INTEGER;
