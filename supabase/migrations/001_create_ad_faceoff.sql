create schema if not exists private;

create table public.ad_faceoff_campaigns (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  category text not null,
  question text not null,
  content_title text not null,
  content_text text not null,
  status text not null default 'active' check (status in ('draft','active','paused','complete')),
  created_at timestamptz not null default now()
);

create table public.ad_faceoff_creatives (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ad_faceoff_campaigns(id) on delete cascade,
  side text not null check (side in ('A','B')),
  brand_name text not null,
  product_name text not null,
  headline text not null,
  story text not null,
  detail text not null,
  call_to_action text not null,
  art_direction text not null,
  unique (campaign_id, side)
);

create table public.ad_faceoff_responses (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ad_faceoff_campaigns(id) on delete cascade,
  creative_a_id uuid not null references public.ad_faceoff_creatives(id),
  creative_b_id uuid not null references public.ad_faceoff_creatives(id),
  choice text not null check (choice in ('A','B','neither')),
  reason_code text not null check (reason_code in ('visual','story','benefits','brand')),
  exposure_seconds integer not null check (exposure_seconds between 18 and 120),
  submitted_at timestamptz not null default now(),
  check (creative_a_id <> creative_b_id)
);

create table public.ad_faceoff_metrics (
  campaign_id uuid primary key references public.ad_faceoff_campaigns(id) on delete cascade,
  choice_a bigint not null default 0,
  choice_b bigint not null default 0,
  neither bigint not null default 0,
  responses_total bigint not null default 0,
  avg_exposure_seconds numeric(8,2) not null default 0,
  reason_counts jsonb not null default '{"visual":0,"story":0,"benefits":0,"brand":0}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.ad_faceoff_campaigns enable row level security;
alter table public.ad_faceoff_creatives enable row level security;
alter table public.ad_faceoff_responses enable row level security;
alter table public.ad_faceoff_metrics enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.ad_faceoff_campaigns, public.ad_faceoff_creatives, public.ad_faceoff_metrics to anon, authenticated;
grant insert on public.ad_faceoff_responses to anon, authenticated;

create policy "Public can read active campaigns"
on public.ad_faceoff_campaigns for select to anon, authenticated
using (status = 'active');

create policy "Public can read creative cards"
on public.ad_faceoff_creatives for select to anon, authenticated
using (exists (
  select 1 from public.ad_faceoff_campaigns c
  where c.id = public.ad_faceoff_creatives.campaign_id and c.status = 'active'
));

create policy "Public can submit completed comparisons"
on public.ad_faceoff_responses for insert to anon, authenticated
with check (
  exposure_seconds >= 18
  and exists (
    select 1
    from public.ad_faceoff_campaigns c
    join public.ad_faceoff_creatives a on a.id = creative_a_id and a.campaign_id = c.id and a.side = 'A'
    join public.ad_faceoff_creatives b on b.id = creative_b_id and b.campaign_id = c.id and b.side = 'B'
    where c.id = public.ad_faceoff_responses.campaign_id and c.status = 'active'
  )
);

create policy "Public can read aggregate campaign metrics"
on public.ad_faceoff_metrics for select to anon, authenticated
using (exists (
  select 1 from public.ad_faceoff_campaigns c
  where c.id = public.ad_faceoff_metrics.campaign_id and c.status = 'active'
));

create or replace function private.bump_ad_faceoff_metrics()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.ad_faceoff_metrics (
    campaign_id, choice_a, choice_b, neither, responses_total,
    avg_exposure_seconds, reason_counts, updated_at
  )
  values (
    new.campaign_id,
    case when new.choice = 'A' then 1 else 0 end,
    case when new.choice = 'B' then 1 else 0 end,
    case when new.choice = 'neither' then 1 else 0 end,
    1,
    new.exposure_seconds,
    jsonb_build_object('visual', case when new.reason_code = 'visual' then 1 else 0 end,
                       'story', case when new.reason_code = 'story' then 1 else 0 end,
                       'benefits', case when new.reason_code = 'benefits' then 1 else 0 end,
                       'brand', case when new.reason_code = 'brand' then 1 else 0 end),
    now()
  )
  on conflict (campaign_id) do update set
    choice_a = public.ad_faceoff_metrics.choice_a + excluded.choice_a,
    choice_b = public.ad_faceoff_metrics.choice_b + excluded.choice_b,
    neither = public.ad_faceoff_metrics.neither + excluded.neither,
    avg_exposure_seconds =
      ((public.ad_faceoff_metrics.avg_exposure_seconds * public.ad_faceoff_metrics.responses_total)
       + excluded.avg_exposure_seconds)
      / (public.ad_faceoff_metrics.responses_total + 1),
    responses_total = public.ad_faceoff_metrics.responses_total + 1,
    reason_counts = jsonb_set(
      public.ad_faceoff_metrics.reason_counts,
      array[new.reason_code],
      to_jsonb(coalesce((public.ad_faceoff_metrics.reason_counts ->> new.reason_code)::integer, 0) + 1),
      true
    ),
    updated_at = now();
  return new;
end;
$$;

create trigger bump_ad_faceoff_metrics_after_response
after insert on public.ad_faceoff_responses
for each row execute function private.bump_ad_faceoff_metrics();

insert into public.ad_faceoff_campaigns
  (slug, name, category, question, content_title, content_text)
values
  ('summer-reset', 'A little refresh', 'Sparkling hydration',
   'Which product would you be more likely to try?',
   'Your next little escape',
   'Take the long way home. Find a new corner of the city, try something you have never ordered, or make a small plan worth looking forward to.')
on conflict (slug) do nothing;

insert into public.ad_faceoff_creatives
  (campaign_id, side, brand_name, product_name, headline, story, detail, call_to_action, art_direction)
select c.id, a.side, a.brand_name, a.product_name, a.headline, a.story, a.detail, a.call_to_action, a.art_direction
from public.ad_faceoff_campaigns c
cross join (values
  ('A', 'DAYBREAK', 'Citrus Salt Sparkler', 'Make room for the longer way home.',
   'A bright citrus fizz with a pinch of sea salt and a little lift for the detour that became the best part of the day.',
   'CITRUS · SEA SALT · 35 CAL', 'Follow the sun', 'Warm apricot sky, illustrated citrus, sunlit trail, playful editorial lettering.'),
  ('B', 'MILEMARK', 'Lime + Mint Hydration', 'Find your second wind.',
   'Cool lime, fresh mint, and a clean electrolyte blend made for the moment your afternoon starts to open up.',
   'LIME · MINT · ZERO ADDED SUGAR', 'Take the next turn', 'Deep cobalt dusk, mint green accents, crisp geometric trail map and athletic typography.')
) as a(side, brand_name, product_name, headline, story, detail, call_to_action, art_direction)
where c.slug = 'summer-reset'
on conflict (campaign_id, side) do nothing;

insert into public.ad_faceoff_metrics (campaign_id)
select id from public.ad_faceoff_campaigns where slug = 'summer-reset'
on conflict (campaign_id) do nothing;

alter publication supabase_realtime add table public.ad_faceoff_metrics;
