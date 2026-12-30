select cron.schedule('draws-minute','* * * * *','select public.run_due_draws()');
