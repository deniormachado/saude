-- Data da última cópia de segurança que a pessoa baixou, para o lembrete semanal valer em todos os aparelhos.
alter table public.perfis add column copia_em timestamptz;
