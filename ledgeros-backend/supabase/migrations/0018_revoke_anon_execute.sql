-- Logged-out visitors can't call any function
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
