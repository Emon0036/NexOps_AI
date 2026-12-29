-- Phase 08 addendum: owner inventory assistant (decided by the user 2026-12-13). Its provider
-- calls are counted with the other AI usage; still no prompt, question or answer text is stored.
ALTER TABLE ai_usage
  MODIFY COLUMN kind ENUM('suggestion', 'test', 'autopilot', 'assistant') NOT NULL;
