import { createClient } from "@supabase/supabase-js";

// Both values are meant to be public. Row-level security protects the data.
export const supabase = createClient(
  "https://mmaiucnxumezvlxfziiq.supabase.co",
  "sb_publishable_DnTtTOO5bVthW6oZIgYzQw_R2DmDVlM"
);
