-- HDFC "Email Account Statement" mails are only a link to the statement (no attachment, no table). Label them accurately.
update public.email_messages
set raw_metadata = jsonb_set(raw_metadata, '{statementPdf,status}', '"no_pdf"')
where raw_metadata->'statementPdf'->>'status' = 'no_rows'
  and coalesce((raw_metadata->'statementPdf'->>'textChars')::int, 99999) < 6000
  and coalesce((raw_metadata->'statementPdf'->>'aiRows')::int, 0) = 0
  and subject ilike 'Email Account Statement%';
