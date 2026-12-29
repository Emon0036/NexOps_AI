-- Commerce 2.2 E05: structured return reasons, so returns can be summarized without reading notes.
-- Additive only; earlier returns keep NULL and are reported as "not recorded".
--   order_events.return_reason   why the units of this event came back
--   order_events.returned_units  how many units this event brought back. NULL on every other event,
--                                including the closing 'returned' status that follows the last
--                                partial return, so no unit is counted twice.
--
-- Recovery: a single statement, so it applies fully or not at all; re-run it after a failure.
-- Rollback after success: see docs/commerce/RUNBOOK.md (0030).

ALTER TABLE order_events
  ADD COLUMN return_reason ENUM('damaged', 'wrong_item', 'size_or_fit', 'not_as_described',
    'changed_mind', 'undeliverable', 'other') NULL,
  ADD COLUMN returned_units INT UNSIGNED NULL;
