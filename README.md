# Quiz

SSC CGL and RRB GK practice site. It supports both personal question saves in
the current browser and a shared Supabase question bank.

## Appearance settings

Open the appearance button in the header to select the provider-neutral Exam
Hall practice preset or choose one of six dark-mode Cyberpunk palettes and six
distinct cursor effects. Appearance preferences are saved locally in the
current browser. Cyberpunk palettes and cursor effects apply only in dark
mode; the Exam Hall style uses a neutral, high-contrast layout in either mode.

## Topic practice sessions

Topic-wise practice saves answers, bookmarks, question order, and elapsed time
in the current browser so an unfinished section can be resumed from its
dashboard card. Completed topic results can be reviewed there, including the
score and time. Use **Reset Section** on a topic card to clear that section's
saved session, result, and progress. New practice and test sessions shuffle
answer choices, and submitting either mode requires confirmation.
The custom cursor remains disabled on touch devices and respects the operating
system's reduced-motion preference. Its movement is locked to the pointer, and
orbit effects keep animating while the pointer is visible.

## Project structure

- `index.html` contains the app layout and loads the classic scripts in order.
- `assets/css/app.css` contains shared, Cyberpunk, and Exam Hall theme styles.
- `assets/css/tailwind.css` is the generated production utility stylesheet.
- `tailwind.config.cjs` and `assets/css/tailwind.input.css` configure its build.
- `js/question-bank.js` contains built-in topics, questions, storage keys, and
  the optional Supabase connection settings.
- `js/settings.js` manages local appearance preferences and cursor behavior.
- `js/app.js` contains quiz state, navigation, rendering, and interaction logic.

Install dependencies and generate the stylesheet with `npm install` and
`npm run build:css`. Rebuild it after adding or changing Tailwind classes.
The app loads the compiled CSS directly, and keeps ordered classic scripts so
existing inline event handlers and local `file://` testing continue to work.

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
that question from the browser's personal revision list. Open **Saved for
Revision** from the dashboard to see saved questions, their answers, and
explanations. Start a practice quiz from that section or remove individual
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

3. Configure `SUPABASE_CONFIG` in `js/question-bank.js` with the project URL
   and its public anon/publishable key. Never put a service-role or secret key
   in this website.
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
