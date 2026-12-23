# Quiz

SSC CGL and RRB GK practice site. The app can store imported questions in the
current browser or publish them to a shared Supabase question bank.

## Enable global question publishing

1. Create a Supabase project.
2. In the Supabase SQL Editor, run this once to create the shared question table
   and its public read/insert policies:

   ```sql
   create table public.questions (
     id text primary key check (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$'),
     topic text not null check (topic ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$'),
     type text not null check (type in ('static', 'dynamic')),
     last_updated text not null check (last_updated ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
     question text not null check (length(question) between 1 and 2000),
     options jsonb not null
       check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 4),
     answer integer not null check (answer >= 0 and answer < jsonb_array_length(options)),
     description text not null default '' check (length(description) <= 5000),
     trick text not null default '' check (length(trick) <= 1000),
     created_at timestamptz not null default now()
   );

   alter table public.questions enable row level security;

   grant select, insert on public.questions to anon;

   create policy "Anyone can read shared questions"
     on public.questions for select to anon using (true);

   create policy "Anyone can publish shared questions"
     on public.questions for insert to anon with check (true);
   ```

3. In `index.html`, replace `YOUR_PROJECT_ID` in `SUPABASE_CONFIG.url` with
   your project's URL and `YOUR_SUPABASE_ANON_KEY` with its **anon/publishable
   key**. Never put a Supabase service-role/secret key in this website.
4. Deploy the updated site. On startup it loads shared questions. Use
   **Import JSON → Publish Globally** to publish an array of questions. New
   questions are immediately visible to all visitors; a question ID already
   present in the shared table is left unchanged.

The public anon policy is necessary for an unauthenticated static site, but
means anyone can publish questions. Database constraints validate the record
shape and prevent updates/deletes through this app; for a production site that
needs spam protection or trusted contributors, add authentication/moderation
or move publishing behind a server-side function. **Save Locally** continues
to use this browser's localStorage and does not require Supabase.

Question objects use this format:

```json
[
  {
    "id": "RRB-001",
    "topic": "rrb_practice_1",
    "type": "static",
    "lastUpdated": "2026-12",
    "question": "Example question?",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "answer": 0,
    "description": "Explanation",
    "trick": "Optional shortcut"
  }
]
```
