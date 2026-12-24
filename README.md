# Quiz

SSC CGL and RRB GK practice site. It supports both personal question saves in
the current browser and a shared Supabase question bank.

## Save questions for this browser

1. Select **Import JSON** and paste a JSON array or choose a `.json` file.
2. Select **Save Locally** to save those questions in this browser's
   `localStorage`. They are loaded automatically the next time this browser
   visits the site.

Local saves belong to this browser profile and website origin. They are not
shared with other visitors and may be removed when browser site data is
cleared.

## Personal revision list

While taking a quiz, use **Save for revision** on a question to add or remove
that question from the browser's personal revision list. The **Saved for
Revision** section on the dashboard shows the saved questions, their answers,
and explanations. Start a practice quiz from that list or remove individual
questions. This list persists in localStorage and is separate from the
question import and quiz progress features.

## Publish questions globally

1. Create a Supabase project.
2. In its SQL Editor, run the following once to create the question table and
   allow visitors to read and publish questions:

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

3. Configure `SUPABASE_CONFIG` in `index.html` with the project URL and its
   public anon/publishable key. Never put a service-role or secret key in this
   website.
4. Deploy the site. Shared questions load from Supabase for all visitors.
   Select **Publish Globally** to make an uploaded question set available to
   everyone. Existing IDs are left unchanged.

Global publishing is public and immediate: anyone who can access the site can
submit questions. For trusted contributors or moderation, require
authentication or move publishing behind a server-side function. Global
publishing does not replace the **Save Locally** action.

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

Imports that use `"type": "current"` are treated as `"dynamic"` questions.
