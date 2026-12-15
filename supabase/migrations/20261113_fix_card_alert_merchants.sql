-- HDFC card alerts ("...we would like to inform you that Rs. X has been debited ... towards MERCHANT on 31 Oct, 2026") were stored
-- with merchant "inform you that Rs". Recover the real merchant from the stored email text and reset the category so it is re-tagged.
update public.transactions t
set merchant = initcap(lower(trim(substring(m.snippet from 'towards (.+?) on \d{1,2} [A-Za-z]{3}'))))
  , category = 'Uncategorized'
from public.email_messages m
where t.email_message_id = m.id and t.merchant like 'inform you%'
  and substring(m.snippet from 'towards (.+?) on \d{1,2} [A-Za-z]{3}') is not null;
