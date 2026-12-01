-- +EVO Events Calendar — Migration 032: in-lieu notes on Singapore public holidays
-- Run this in Supabase: Project -> SQL Editor -> New Query -> paste -> Run
-- Safe to run more than once. It only fills the note (details) of these rows
-- when the note is still empty; any note you have already written is kept.
-- Sunday public holidays get "Off in lieu: Monday ...", and the Monday rows get
-- "In lieu of ... (Sunday ...)". Source: Ministry of Manpower, 2026 and 2027 lists.

update holidays h
   set details = v.note
  from (values
    ('2026-05-31', 'Off in lieu: Monday 1 Jun 2026.'),
    ('2026-08-09', 'Off in lieu: Monday 10 Aug 2026.'),
    ('2026-11-08', 'Off in lieu: Monday 9 Nov 2026.'),
    ('2027-02-07', 'Off in lieu: Monday 8 Feb 2027.'),
    ('2026-06-01', 'Public holiday in lieu of Vesak Day (Sunday 31 May 2026).'),
    ('2026-08-10', 'Public holiday in lieu of National Day (Sunday 9 Aug 2026).'),
    ('2026-11-09', 'Public holiday in lieu of Deepavali (Sunday 8 Nov 2026).'),
    ('2027-02-08', 'Public holiday in lieu of Chinese New Year Day 2 (Sunday 7 Feb 2027).')
  ) as v(d, note)
 where h.holiday_date = v.d::date
   and h.type like 'National (SG Public Holiday%'
   and (h.details is null or btrim(h.details) = '')
   and (
        (v.d in ('2026-06-01','2026-08-10','2026-11-09','2027-02-08') and h.name ilike '%lieu%')
     or (v.d in ('2026-05-31','2026-08-09','2026-11-08','2027-02-07') and h.name not ilike '%lieu%')
   );
