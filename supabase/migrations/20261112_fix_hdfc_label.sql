-- Mail from hdfcbank.bank.in was labelled "Hdfcbank Bank"; alerts from hdfcbank.net use "HDFC Bank". Unify on the proper name.
update public.transactions set account_label = regexp_replace(account_label, '^Hdfcbank Bank', 'HDFC Bank') where account_label like 'Hdfcbank Bank%';
