-- +EVO Events Calendar — Migration 031: Singapore public holidays 2026-2027 check
-- Run this in Supabase: Project -> SQL Editor -> New Query -> paste -> Run
-- Safe to run more than once. It only ADDS holidays that are missing and fixes
-- one date; it never deletes or renames anything you already have.
-- Source: Ministry of Manpower (mom.gov.sg/employment-practices/public-holidays;
-- press releases of 16 Jun 2025 for 2026 and 18 Jun 2026 for 2027).
-- A Sunday public holiday is observed on the Monday after ("(In-Lieu)" rows,
-- the same naming the 2026 seed already uses).
--   1. Hari Raya Puasa 2026 is Saturday 21 Mar (older seed had 20 Mar): moved
--      only if the row is still on 20 Mar and nothing else holds 21 Mar.
--   2. Adds any missing 2026 public holiday or in-lieu Monday (1 Jun, 10 Aug, 9 Nov).
--   3. Adds the 2027 public holidays, including Mon 8 Feb 2027 in lieu of CNY Day 2.
-- Hari Raya Puasa and Haji are moon-sighting based, so they stay "provisional".

update holidays
   set holiday_date = '2026-03-21'
 where holiday_date = '2026-03-20'
   and name = 'Hari Raya Puasa'
   and not exists (select 1 from holidays h2
                    where h2.holiday_date = '2026-03-21' and h2.name = 'Hari Raya Puasa');

insert into holidays (holiday_date, name, type)
select v.d::date, v.n, v.t
from (values
  ('2026-01-01', E'New Year''s Day',          'National (SG Public Holiday)'),
  ('2026-02-17', 'Chinese New Year (Day 1)',  'National (SG Public Holiday)'),
  ('2026-02-18', 'Chinese New Year (Day 2)',  'National (SG Public Holiday)'),
  ('2026-03-21', 'Hari Raya Puasa',           'National (SG Public Holiday, provisional)'),
  ('2026-04-03', 'Good Friday',               'National (SG Public Holiday)'),
  ('2026-05-01', 'Labour Day',                'National (SG Public Holiday)'),
  ('2026-05-27', 'Hari Raya Haji',            'National (SG Public Holiday, provisional)'),
  ('2026-05-31', 'Vesak Day',                 'National (SG Public Holiday)'),
  ('2026-06-01', 'Vesak Day (In-Lieu)',       'National (SG Public Holiday)'),
  ('2026-08-09', 'National Day',              'National (SG Public Holiday)'),
  ('2026-08-10', 'National Day (In-Lieu)',    'National (SG Public Holiday)'),
  ('2026-11-08', 'Deepavali',                 'National (SG Public Holiday)'),
  ('2026-11-09', 'Deepavali (In-Lieu)',       'National (SG Public Holiday)'),
  ('2026-12-25', 'Christmas Day',             'National (SG Public Holiday)'),
  ('2027-01-01', E'New Year''s Day',          'National (SG Public Holiday)'),
  ('2027-02-06', 'Chinese New Year (Day 1)',  'National (SG Public Holiday)'),
  ('2027-02-07', 'Chinese New Year (Day 2)',  'National (SG Public Holiday)'),
  ('2027-02-08', 'Chinese New Year (Day 2) (In-Lieu)', 'National (SG Public Holiday)'),
  ('2027-03-10', 'Hari Raya Puasa',           'National (SG Public Holiday, provisional)'),
  ('2027-03-26', 'Good Friday',               'National (SG Public Holiday)'),
  ('2027-05-01', 'Labour Day',                'National (SG Public Holiday)'),
  ('2027-05-17', 'Hari Raya Haji',            'National (SG Public Holiday, provisional)'),
  ('2027-05-20', 'Vesak Day',                 'National (SG Public Holiday)'),
  ('2027-08-09', 'National Day',              'National (SG Public Holiday)'),
  ('2027-10-28', 'Deepavali',                 'National (SG Public Holiday)'),
  ('2027-12-25', 'Christmas Day',             'National (SG Public Holiday)')
) as v(d, n, t)
where not exists (
  select 1 from holidays h
   where h.holiday_date = v.d::date
     and h.type like 'National (SG Public Holiday%'
);
