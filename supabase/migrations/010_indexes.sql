-- 010_indexes.sql
-- à¹€à¸žà¸´à¹ˆà¸¡ index à¸—à¸µà¹ˆà¸£à¸­à¸‡à¸£à¸±à¸š query à¸—à¸µà¹ˆà¸«à¸™à¹‰à¸² /admin à¹€à¸£à¸µà¸¢à¸à¸šà¹ˆà¸­à¸¢
-- à¸«à¸¥à¸±à¸à¸à¸²à¸£: à¹„à¸¡à¹ˆà¹à¸•à¸°à¸‚à¹‰à¸­à¸¡à¸¹à¸¥ à¹„à¸¡à¹ˆà¹à¸•à¸° policy à¹„à¸¡à¹ˆ drop à¸­à¸°à¹„à¸£ à¹à¸¥à¸°à¸£à¸±à¸™à¸‹à¹‰à¸³à¹„à¸”à¹‰ (idempotent)
-- à¸•à¹‰à¸­à¸‡à¸£à¸±à¸™à¸šà¸™ staging/local à¸à¹ˆà¸­à¸™ production à¸•à¸²à¸¡ AGENTS.md Â§2

do $$
begin
  -- banners: à¸«à¸™à¹‰à¸² admin à¸à¸£à¸­à¸‡à¸”à¹‰à¸§à¸¢ contains(category_ids, [..]) à¹à¸¥à¸° contains(pinned_category_ids, [..])
  if to_regclass('public.banners') is not null then
    execute 'create index if not exists idx_banners_category_ids_gin
             on public.banners using gin (category_ids)';

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'banners'
        and column_name = 'pinned_category_ids'
    ) then
      execute 'create index if not exists idx_banners_pinned_category_ids_gin
               on public.banners using gin (pinned_category_ids)';
    end if;

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'banners'
        and column_name = 'is_public'
    ) then
      execute 'create index if not exists idx_banners_public_created
               on public.banners (is_public, created_at desc)';
    end if;
  end if;

  -- deliveries: à¸”à¸²à¸§à¸™à¹Œà¹‚à¸«à¸¥à¸”à¸•à¸²à¸¡ token (à¸¡à¸µ unique à¸­à¸¢à¸¹à¹ˆà¹à¸¥à¹‰à¸§) à¹à¸¥à¸°à¸„à¹‰à¸™à¸•à¸²à¸¡ banner / à¹€à¸§à¸¥à¸²
  if to_regclass('public.deliveries') is not null then
    execute 'create index if not exists idx_deliveries_banner_id
             on public.deliveries (banner_id)';
    execute 'create index if not exists idx_deliveries_expires_at
             on public.deliveries (expires_at)';
  end if;

  -- accounts: à¸£à¸²à¸¢à¸à¸²à¸£à¸«à¸™à¹‰à¸² admin à¹€à¸£à¸µà¸¢à¸‡à¸•à¸²à¸¡ created_at à¹à¸¥à¸°à¸à¸£à¸­à¸‡à¸”à¹‰à¸§à¸¢ status
  if to_regclass('public.accounts') is not null then
    execute 'create index if not exists idx_accounts_status_created
             on public.accounts (status, created_at desc)';
  end if;

  -- visitor_logs: à¸«à¸™à¹‰à¸²à¸£à¸²à¸¢à¸à¸²à¸£à¹€à¸£à¸µà¸¢à¸‡à¸•à¸²à¸¡ visited_at à¹à¸¥à¸°à¸„à¸´à¸”à¸ªà¸–à¸´à¸•à¸´à¸•à¸²à¸¡à¸Šà¹ˆà¸§à¸‡à¹€à¸§à¸¥à¸²
  if to_regclass('public.visitor_logs') is not null then
    execute 'create index if not exists idx_visitor_logs_visited_at
             on public.visitor_logs (visited_at desc)';
  end if;

  -- banner_categories: à¹€à¸£à¸µà¸¢à¸‡à¸•à¸²à¸¡ sort_order
  if to_regclass('public.banner_categories') is not null then
    execute 'create index if not exists idx_banner_categories_sort_order
             on public.banner_categories (sort_order)';
  end if;
end $$;

-- à¸«à¸¡à¸²à¸¢à¹€à¸«à¸•à¸¸: à¹„à¸¡à¹ˆà¸ªà¸£à¹‰à¸²à¸‡ index à¸šà¸™ accounts_public à¹€à¸žà¸£à¸²à¸°à¹€à¸›à¹‡à¸™ VIEW (à¸—à¸³à¹„à¸¡à¹ˆà¹„à¸”à¹‰à¹ƒà¸™ Postgres)
-- index à¸—à¸µà¹ˆà¸Šà¹ˆà¸§à¸¢ view à¸™à¸µà¹‰à¸„à¸·à¸­ idx_accounts_status_created à¸šà¸™à¸•à¸²à¸£à¸²à¸‡à¸à¸²à¸™ accounts
