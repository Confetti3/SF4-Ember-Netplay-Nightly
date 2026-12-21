-- Organizers watching and holding their sets (gap 16, 3 December). A grant
-- lets one Ember ID watch one match as staff would, for an organizer whose
-- site runs the event under a connection it shares with others. A held
-- start keeps the set's next game from starting until the organizer lets it
-- go; the binding carries it to the room.
CREATE TABLE match_watch_grants (
    match_id TEXT NOT NULL REFERENCES matches(id),
    ember_id TEXT NOT NULL,
    granted_at INTEGER NOT NULL,
    granted_by TEXT NOT NULL,
    PRIMARY KEY (match_id, ember_id)
);
ALTER TABLE match_rooms ADD COLUMN start_held INTEGER NOT NULL DEFAULT 0;
-- When a held start lets go by itself (Unix seconds): the break after the
-- set on stream ends. NULL waits for the organizer.
ALTER TABLE match_rooms ADD COLUMN start_release_at INTEGER;
