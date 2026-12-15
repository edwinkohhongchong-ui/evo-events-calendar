-- +EVO Events Calendar — Migration 033: per-date preacher on repeating Gatherings
-- Run this in Supabase: Project -> SQL Editor -> New Query -> paste -> Run
-- Safe to run more than once. It only ADDS two nullable columns; no existing
-- row or value is changed.
--
-- event_overrides already holds the per-date deviations of a repeating series
-- (new_date, new_time, new_end_date). preacher_name adds "this Sunday has its
-- own preacher" without pulling that date out of the series:
--   null   = no preacher override, the date inherits the series' preacher
--   ''     = this date deliberately has no preacher
--   'Name' = this date's preacher
--
--
-- gathering_type works the same way: null = the date uses the series' Gathering
-- Type, otherwise that date's type (changes its auto-built name only).
--
-- IMPORTANT: run this BEFORE the app version that uses it is deployed.

alter table event_overrides add column if not exists preacher_name text;
alter table event_overrides add column if not exists gathering_type text;
