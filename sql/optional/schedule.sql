create extension if not exists pg_cron;
select cron.schedule('draws-minute','* * * * *','select public.run_due_draws()');
