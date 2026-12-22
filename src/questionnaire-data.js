(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyQuestionnaireData = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  // Question helpers. Every question is optional. kinds: long (default), short, list (one per line), choice, multi.
  function L(t, help) { return { t: t, kind: "long", help: help || "" }; }
  function T(t, help) { return { t: t, kind: "short", help: help || "" }; }
  function LST(t, help) { return { t: t, kind: "list", help: help || "" }; }
  function C(t, opts, help) { return { t: t, kind: "choice", opts: opts, help: help || "" }; }
  function M(t, opts, help) { return { t: t, kind: "multi", opts: opts, help: help || "" }; }
  const SCALE = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];

  // S(id, group, file, title, private, intro, questions)
  // file is relative to core/personal/ (personal) or core/business/<slug>/ (business).
  function S(id, group, file, title, priv, intro, qs) {
    return { id: id, group: group, file: file, title: title, private: !!priv, intro: intro, q: qs };
  }

  const personal = [
    // ---- You ----
    S("p.about", "You", "profile/about-me.md", "About me", false,
      "The basics an AI should know before it helps you with anything.", [
        T("What should I call you?"),
        T("Where do you live, and what time zone are you in?"),
        T("Which languages do you speak, and which one do you want replies in?"),
        T("In one sentence, who are you?"),
        L("What do people say you are great at?"),
        L("What makes you different from other people who do what you do? Your quirks and your odd strengths count."),
        T("Pronouns, age range or life stage. Only if you want your AI to use them."),
        L("What is the one thing an AI must know about you before it helps you with anything?")
      ]),
    S("p.story", "You", "profile/story-and-background.md", "Story and background", false,
      "Your story is the context that stops an AI from giving you generic advice.", [
        L("Where did you grow up, and what shaped you most?"),
        L("What were the turning points in your life so far?"),
        L("What setbacks or failures taught you the most?"),
        L("What are you proudest of?"),
        L("Who were your mentors or biggest influences?"),
        L("Tell the story of why you do what you do, the way you would tell it to a friend."),
        L("Give a short summary of your working life so far.")
      ]),
    S("p.strengths", "You", "profile/strengths-and-weaknesses.md", "Strengths and weaknesses", false,
      "Honest answers let an AI cover your weak spots instead of flattering you.", [
        LST("What are your top strengths?"),
        LST("What are your weaknesses or blind spots?"),
        LST("What gives you energy?"),
        LST("What drains you?"),
        LST("What would you do for free because you love it?"),
        LST("What skills do you want to build next?"),
        L("Where do you tend to procrastinate, and what usually breaks the spell?")
      ]),
    S("p.people", "You", "profile/people-who-matter.md", "People who matter", true,
      "Names stay on your device unless you turn this section to shared. Add what an AI needs to know about each person.", [
        L("Who are the five people closest to you, and what should an AI know about each?"),
        L("Who do you work with most, and how do they like to be contacted?"),
        L("Who do you go to for advice, and about what?"),
        L("Who do you want to model your work or life on, and what do they do that you want to copy?"),
        L("Is there anyone an AI should never contact or mention for you?")
      ]),

    // ---- Values and mindset ----
    S("p.values", "Values and mindset", "values/values-and-principles.md", "Values and principles", false,
      "These become the rules your AI follows when it has to choose.", [
        LST("What are your top five values?"),
        LST("What principles do you try to live by?"),
        LST("What lines will you never cross?"),
        L("What does a good life look like to you?"),
        L("What do you stand for that you want your work to show?"),
        L("When two good things conflict, how do you choose?")
      ]),
    S("p.mindset", "Values and mindset", "values/mindset-and-fears.md", "Mindset and fears", true,
      "Fears and doubts are useful for an AI coach to know. Share only what you are comfortable with.", [
        L("What are you most afraid of when it comes to your goals?"),
        L("What stories do you tell yourself that hold you back? (for example: I am not enough, I am too late)"),
        L("When do you feel like an imposter?"),
        L("How do you respond under pressure?"),
        L("What do you tell yourself when you are stuck?"),
        L("What decision have you been avoiding?"),
        L("What would courage look like for you this month?"),
        C("When you procrastinate, how do you want your AI to respond?", ["Gentle nudge", "Direct push", "Ask me why", "Leave me alone until I ask"])
      ]),

    // ---- Goals ----
    S("p.goals", "Goals", "goals/goals.md", "Goals", false,
      "Write your goals the way you would say them out loud. The reasons matter as much as the goal.", [
        L("What is your biggest goal for the next one to two years?"),
        L("Shrink it. What would be true in six months if you were on track?"),
        L("What is the one passion project you have always wanted to do?"),
        L("Why is this important to you? Give specific reasons, not slogans."),
        L("What does good look like? How will you feel, and what will you be able to do?"),
        L("What happens if you do not do this? What does it cost you in a year, in five years?"),
        L("What stands in your way? Include money, time, skills, fear and other people."),
        T("By what date do you want the first real result?"),
        L("Who do you become if you achieve it?")
      ]),
    S("p.vision", "Goals", "goals/six-month-vision.md", "Six-month vision", false,
      "Two short stories: six months from now if you act, and if you do not.", [
        L("Describe an ordinary day six months from now if you reach your goal."),
        L("Describe the same day if nothing changed."),
        L("If you got 10 to 20 hours a week back, what would you do with them?"),
        L("What would you start, or grow, if time were not the problem?"),
        L("What would be different for the people you love?"),
        L("What will you stop doing?")
      ]),
    S("p.decisions", "Goals", "goals/decisions-and-commitments.md", "Decisions and commitments", false,
      "A decision only holds when you commit to a first step and resolve to keep going.", [
        LST("What decisions are you ready to make now?"),
        LST("What can you do in the next 24 hours to lock one of them in?"),
        T("Who holds you accountable, and how often do you check in?"),
        LST("Which habits do you want to build?"),
        LST("What do you want to stop?"),
        L("What does a bad week look like for you, and what should your AI do when it sees one?"),
        L("How should your AI nudge you toward your commitments?")
      ]),
    S("p.areas", "Goals", "goals/life-areas.md", "Life areas check", true,
      "Rate each area from 1 (needs a lot of work) to 10 (thriving). Be honest, nobody sees this unless you share it.", [
        C("Health and energy", SCALE), C("Close relationships", SCALE), C("Money", SCALE),
        C("Work or business", SCALE), C("Fun and play", SCALE), C("Learning and growth", SCALE),
        C("Contribution and giving back", SCALE), C("Home and surroundings", SCALE), C("Purpose and meaning", SCALE),
        L("Which area has the biggest gap, and what is the smallest step toward fixing it?")
      ]),

    // ---- Health ----
    S("p.fitness", "Health", "health/body-and-fitness.md", "Body and fitness", true,
      "For planning only. An AI is not a doctor.", [
        L("How would you describe your fitness today?"),
        LST("Which kinds of exercise do you enjoy?"),
        L("Do you have injuries or limits an AI should plan around?"),
        L("What are your fitness goals?"),
        T("How many days a week can you realistically train?"),
        L("What equipment or gym do you have access to?"),
        L("What wearables or apps do you use?")
      ]),
    S("p.nutrition", "Health", "health/nutrition.md", "Nutrition", true,
      "Used for meal planning and shopping lists.", [
        L("How do you eat on a typical day?"),
        LST("Allergies, intolerances or foods you avoid."),
        LST("Foods you love and foods you hate."),
        C("How much time do you want to spend cooking?", ["Almost none", "15 to 30 minutes", "30 to 60 minutes", "I love to cook"]),
        L("What is your food budget and where do you shop?"),
        L("Any supplements or special diets?"),
        L("What would make healthy eating easier?")
      ]),
    S("p.sleep", "Health", "health/sleep-and-energy.md", "Sleep and energy", true,
      "Energy is the quiet limit on every other goal.", [
        T("What time do you usually go to bed and wake up?"),
        L("What gets in the way of good sleep?"),
        L("When are you at your best during the day?"),
        L("How do caffeine, screens and stress affect you?"),
        L("What would an ideal evening wind-down look like?"),
        L("What does it look like when you are running on empty?")
      ]),
    S("p.mental", "Health", "health/mental-wellbeing.md", "Mental wellbeing", true,
      "Keep this section private. It helps an AI be kind at the right moments.", [
        LST("What stresses you most right now?"),
        LST("What helps you feel better?"),
        L("What practices do you use (meditation, journaling, prayer, walks)?"),
        L("Who supports you?"),
        L("When you are low, what should an AI do and what should it avoid?"),
        L("Do you work with a therapist or coach? (optional)")
      ]),
    S("p.medical", "Health", "health/medical.md", "Medical basics", true,
      "Optional. Only add what you want an assistant to remember, like appointments. This is not medical advice.", [
        L("Conditions or medications your assistant should know about."),
        LST("Doctors, clinics and pharmacies you use."),
        LST("Upcoming appointments or check-ups."),
        L("Insurance details you want handled (no policy numbers here, use the Secrets screen)."),
        L("What should an assistant never advise on?")
      ]),

    // ---- Relationships ----
    S("p.family", "Relationships", "relationships/family.md", "Family and household", true,
      "Who is in your life every day, and what each person needs.", [
        L("Who lives in your home? Give names, ages and what an AI should know about each."),
        LST("Pets and their needs."),
        L("Extended family you stay in touch with."),
        L("What does each person in your household need from you?"),
        L("What tasks do you wish someone else would handle for the family?"),
        L("What family traditions do you want to keep?")
      ]),
    S("p.partner", "Relationships", "relationships/partner-and-love.md", "Partner and love life", true,
      "Skip this if it does not apply.", [
        L("Tell your AI about your partner, in your words."),
        L("How do you divide chores and responsibilities?"),
        L("What do you want more of together?"),
        LST("Date ideas and rituals you love."),
        L("What should your AI remember so you are a better partner?")
      ]),
    S("p.friends", "Relationships", "relationships/friends-and-community.md", "Friends and community", true,
      "", [
        LST("Who are your close friends and what is your history with each?"),
        L("Which communities, clubs or groups are you part of?"),
        C("How much social time do you want?", ["Very little", "A bit each week", "A lot", "Depends on the season"]),
        LST("Who do you owe a call, message or thank-you?"),
        L("What would you like to do more with friends?")
      ]),
    S("p.dates", "Relationships", "relationships/important-dates.md", "Important dates and gifts", true,
      "Dates your assistant should remember and prepare for.", [
        LST("Birthdays and anniversaries (name and date)."),
        LST("Holidays you celebrate and how."),
        L("Gift ideas for the people closest to you."),
        L("How far ahead do you want reminders?")
      ]),

    // ---- Money ----
    S("p.income", "Money", "money/income-and-spending.md", "Income and spending", true,
      "Rough numbers are enough. Never write account numbers or logins here.", [
        L("What are your income sources and roughly how much comes in each month?"),
        L("What are your fixed monthly bills?"),
        LST("What subscriptions do you pay for?"),
        L("Where does money leak without you noticing?"),
        L("How do you budget now, and what would you like to change?")
      ]),
    S("p.savings", "Money", "money/savings-debt-investing.md", "Savings, debt and investing", true,
      "", [
        L("What are your savings goals?"),
        L("What debts do you have and which worries you most?"),
        L("How do you invest, and how comfortable are you with risk?"),
        T("Do you have an emergency fund, and how many months does it cover?"),
        L("What is your plan for retirement?"),
        L("Which advisors, accountants or planners do you use?")
      ]),
    S("p.moneygoals", "Money", "money/money-goals-and-beliefs.md", "Money goals and beliefs", true,
      "", [
        L("What does money mean to you?"),
        L("What is your number for financial freedom?"),
        LST("Big purchases or investments you plan in the next two years."),
        L("What are your fears about money?"),
        LST("Which money tasks do you want to hand off (invoices, bills, tracking)?")
      ]),

    // ---- Home and family life ----
    S("p.household", "Home and family life", "home/household.md", "Household", false,
      "", [
        L("Describe your home and the systems that keep it running."),
        LST("Recurring chores and who does them."),
        LST("Maintenance, repairs or projects you keep putting off."),
        L("What do you want an assistant to remind you about at home?"),
        L("Which home tasks would you love to hand off?")
      ]),
    S("p.meals", "Home and family life", "home/meals-and-groceries.md", "Meals and groceries", false,
      "", [
        L("What does a typical week of dinners look like?"),
        LST("Recipes your family loves."),
        L("Where do you buy groceries and how often?"),
        L("What are the food preferences of everyone you cook for?"),
        T("What is your weekly food budget?"),
        L("What would make meal planning painless?")
      ]),
    S("p.travel", "Home and family life", "home/travel-and-events.md", "Travel and events", false,
      "", [
        L("What trips or events are coming up and who is going?"),
        L("What is your travel style?"),
        LST("Airlines, hotels and loyalty programs you use (names only)."),
        L("What do you always forget or hate planning?"),
        L("Would you like a separate plan for each person on a trip or event? Describe how.")
      ]),
    S("p.kids", "Home and family life", "home/kids-and-school.md", "Kids and school", true,
      "", [
        L("Names, ages and schools of your children."),
        LST("Teachers, coaches and contacts."),
        L("Activities and schedules each week."),
        L("What school emails or forms eat your time?"),
        L("What does each child need from you right now?"),
        L("What would you like handled automatically (permission slips, reminders, pickups)?")
      ]),

    // ---- Work and learning ----
    S("p.career", "Work and learning", "work/career-history.md", "Career history", false,
      "", [
        L("What is your current role and what do you really do all day?"),
        L("Past roles and what you learned."),
        LST("Your biggest achievements."),
        L("Education, training and certifications."),
        L("What do you want to do next in your career?"),
        L("Link to a resume or profile, if you want your assistant to use it.")
      ]),
    S("p.expertise", "Work and learning", "work/skills-and-expertise.md", "Skills and expertise", false,
      "Teach your AI how you do what you are good at, step by step.", [
        L("What are you an expert at?"),
        L("How do you do it? Walk through your process in order."),
        L("What does good look like in your craft? What is your taste?"),
        LST("Rules of thumb or methods you trust."),
        L("What do beginners usually get wrong?"),
        L("What could you teach other people?")
      ]),
    S("p.learning", "Work and learning", "work/learning.md", "Learning", false,
      "", [
        LST("What are you learning right now?"),
        C("How do you learn best?", ["Reading", "Video", "Doing", "Talking it through", "A mix"]),
        LST("Books, courses and people you follow."),
        T("How many hours a week can you give to learning?"),
        L("Which proven people could you model, and what exactly would you copy?"),
        L("How do you turn learning into action?"),
        L("What do you want to understand better about AI?")
      ]),

    // ---- Routines and time ----
    S("p.routine", "Routines and time", "routines/daily-routine.md", "Daily routine", false,
      "", [
        L("Describe your ideal morning and evening."),
        T("When do you do your best focused work?"),
        T("When do you check email and messages?"),
        LST("Non-negotiables in your day."),
        L("What does a day look like when it goes wrong?"),
        L("What is one thing about your routine you would change?")
      ]),
    S("p.calendar", "Routines and time", "routines/calendar-and-time.md", "Calendar and time", false,
      "", [
        LST("Which calendars do you use?"),
        L("What is your typical week?"),
        LST("Fixed commitments that never move."),
        LST("Rules for scheduling (for example: never book over school events, no calls before 10)."),
        L("How much buffer do you want between things?"),
        L("Where does your time leak?")
      ]),
    S("p.inbox", "Routines and time", "routines/communication-inbox.md", "Email and messages", false,
      "", [
        LST("Which inboxes and message apps do you use?"),
        T("How many emails and messages do you get on a typical day?"),
        LST("Who are the people whose messages are always urgent?"),
        L("What kinds of messages can wait, and which can be answered with a template?"),
        L("How should replies sound? Give a sample."),
        C("What may your assistant do with email?", ["Draft only", "Draft and queue for approval", "Send routine replies on its own"]),
        L("How do you sign off?")
      ]),

    // ---- Interests and meaning ----
    S("p.hobbies", "Interests and meaning", "interests/hobbies-and-creativity.md", "Hobbies and creativity", false,
      "", [
        LST("What are your hobbies?"),
        L("What creative project do you want to finish?"),
        L("Do you worry AI will hurt your creativity? Say what you would and would not want AI to touch."),
        L("What did you love as a kid that you do not do anymore?"),
        L("What would you do with a free weekend?")
      ]),
    S("p.meaning", "Interests and meaning", "interests/spirituality-and-meaning.md", "Meaning and beliefs", true,
      "Only if you want your AI to respect this.", [
        L("What gives your life meaning?"),
        L("What beliefs or practices matter to you?"),
        L("Should your AI bring this into its advice or leave it out?"),
        L("Which topics are sensitive for you?")
      ]),
    S("p.legacy", "Interests and meaning", "interests/legacy-and-bucket-list.md", "Legacy and bucket list", false,
      "", [
        L("What do you want to be remembered for?"),
        LST("Places you want to see."),
        LST("Experiences you want to have."),
        LST("People you want to thank."),
        L("What do you want to have done by your next big birthday?")
      ]),
    S("p.taste", "Interests and meaning", "interests/entertainment-and-taste.md", "Entertainment and taste", false,
      "", [
        LST("Books, shows, films and music you love."),
        LST("Podcasts, creators and news sources you trust."),
        LST("Brands you love."),
        L("What is your sense of humor like?"),
        L("What do you want recommendations for?")
      ]),

    // ---- Voice and style ----
    S("p.voice", "Voice and style", "voice/communication-style.md", "Communication style", false,
      "This is how an AI writes as you. Paste real examples if you can.", [
        C("How do you write?", ["Short and plain", "Warm and chatty", "Formal", "Playful", "Direct and blunt"]),
        LST("Words and phrases you love."),
        LST("Words and phrases you hate."),
        L("How do you use humor, emoji and exclamation marks?"),
        L("Paste two samples of writing that sound like you."),
        L("Paste one sample that does NOT sound like you, and say why."),
        C("How blunt should your AI be with you?", ["Gentle", "Balanced", "Blunt"]),
        T("What reading level do you want in replies?")
      ]),
    S("p.style", "Voice and style", "voice/taste-and-style.md", "Taste and style", false,
      "", [
        LST("Favorite colors."),
        LST("Fonts, styles or designs you like."),
        L("Designs or brands whose look you admire (links welcome)."),
        L("What do you dislike visually?"),
        L("How would you describe your personal style in three words?")
      ]),
    S("p.bio", "Voice and style", "voice/bio-and-stories.md", "Bio and signature stories", false,
      "", [
        L("Write your short bio (two sentences)."),
        L("Write your long bio."),
        LST("Social handles and links."),
        LST("Stories you tell again and again."),
        LST("Topics you could speak about."),
        L("What should your bio never say?")
      ]),

    // ---- Working with AI ----
    S("p.aiexp", "Working with AI", "ai/ai-experience.md", "Your AI experience", false,
      "Where you are today. There is no wrong answer.", [
        C("Where are you with AI today?", ["Just getting started", "I use it now and then", "I ask it questions and edit the answers", "I have systems that run for me", "I run always-on agents"]),
        M("Which AI tools do you use?", ["ChatGPT", "Claude", "Gemini", "Grok", "Copilot", "Perplexity", "Ollama or local models", "Other"]),
        LST("Which AI subscriptions do you pay for?"),
        L("What has worked well?"),
        L("What has frustrated you? (for example: asked for A and got B, it forgot me, it was generic)"),
        C("How technical are you?", ["Not technical", "Comfortable with apps", "I can script a bit", "I build software"]),
        L("What worries you about AI?")
      ]),
    S("p.handoff", "Working with AI", "ai/hand-off.md", "Hand off and never hand off", false,
      "Draw a line down a page. On the left, everything you would hand off. On the right, what you would never hand off.", [
        LST("Everything you would hand off if you could. One per line, nothing is too small."),
        LST("Pick your top three to hand off first, and say why each."),
        LST("What would you never hand off?"),
        LST("What would you do for free because you love it?"),
        T("How many hours a week would you like back?"),
        L("What would you do with those hours?"),
        L("Which of your hand-off tasks have a clear checklist already?")
      ]),
    S("p.assistant", "Working with AI", "ai/assistant-preferences.md", "Assistant preferences", false,
      "How your assistant should behave day to day.", [
        T("What do you want to name your assistant?"),
        L("What should its personality be like?"),
        T("How should it address you?"),
        C("How proactive should it be?", ["Only when I ask", "Suggest, then wait", "Act on routine things and tell me", "Act and report later"]),
        C("How long should its replies be?", ["One line", "Short", "Medium", "Detailed"]),
        LST("What must it double-check before it answers?"),
        LST("What must it always ask permission for?"),
        L("What mistakes has an assistant made before that you never want repeated?")
      ]),
    S("p.brief", "Working with AI", "ai/daily-brief.md", "Daily brief", false,
      "A short morning note that tells you what matters today.", [
        T("What time do you want your brief?"),
        C("Where should it appear?", ["In my AI chat", "By email", "As a note in Dewey", "On my phone"]),
        LST("What sources should it read (email, calendar, tasks, notes, news)?"),
        L("How should it decide what is important?"),
        L("What format do you like (the one thing, then the rest)?"),
        C("Should it draft replies for you?", ["No", "Yes, drafts only", "Yes, and queue them for approval"]),
        L("Should it make a separate brief for family members? Say who and what each needs.")
      ]),
    S("p.alwayson", "Working with AI", "ai/always-on-limits.md", "Always-on limits", false,
      "Rules for an agent that works while you are away.", [
        LST("What can an always-on agent do without asking?"),
        LST("What must it ask you first?"),
        LST("What must it never do?"),
        L("What data may it see? What is off limits?"),
        T("Is there a spending limit? (for example: nothing over 0)"),
        T("What hours may it work, and how should it notify you?"),
        L("How will you review what it did, and how often?")
      ]),
    S("p.privacy", "Working with AI", "ai/privacy-and-data.md", "Privacy and data", false,
      "Tells Dewey what must stay on your device.", [
        L("Which topics or people are private? An AI must never send these to a cloud model."),
        LST("What should be redacted before text leaves your device?"),
        L("Where do you keep your files today (Drive, Notion, GitHub, local)?"),
        L("Who else may see your Dewey folder?"),
        L("How do you back up?"),
        L("Do you work under rules like HIPAA, GDPR or an employer policy?")
      ]),
    S("p.apps", "Working with AI", "ai/apps-and-accounts.md", "Apps and accounts", false,
      "Write app names only. Never paste passwords, keys or tokens. Use the Secrets screen for those.", [
        LST("Email and calendar apps you use."),
        LST("Where your notes, files and documents live."),
        LST("Social, payment, CRM and finance tools."),
        LST("Automations you already have."),
        L("Which apps should your assistant connect to first?"),
        L("What is the one app you wish talked to the others?")
      ]),
    S("p.skills", "Working with AI", "ai/skills-to-build.md", "Skills to build", false,
      "A skill is a saved set of steps. If you have explained something twice, it wants to be a skill.", [
        LST("What do you explain to AI over and over?"),
        LST("Which tasks do you do the same way every time?"),
        L("Pick one. When does it start, what are the steps, and what does a good result look like?"),
        L("Paste an example of a result you were happy with."),
        L("How do you know it is right? What do you check?"),
        L("Which of your tasks should have a person check them before they go out?")
      ])
  ];

  const business = [
    // ---- Basics ----
    S("b.basics", "Basics", "business.md", "The business", false,
      "The facts an AI needs about this business.", [
        T("Business name"),
        T("In one sentence, what do you do and for whom?"),
        T("Legal name and type (LLC, sole trader, none yet)"),
        T("Website and main links"),
        T("Where are you based and where do you serve?"),
        T("Industry or niche"),
        C("What stage is it at?", ["Idea", "Just starting", "Growing", "Established", "Winding down"]),
        T("When did it start?"),
        L("Why did you start it?"),
        L("What is the mission?"),
        C("Roughly what is the yearly revenue?", ["Not started", "Under 10k", "10k to 50k", "50k to 250k", "250k to 1M", "Over 1M"])
      ]),

    // ---- Strategy ----
    S("b.goals", "Strategy", "strategy/vision-and-goals.md", "Vision and goals", false,
      "", [
        L("Where should this business be in three years?"),
        L("What are your 12-month goals?"),
        L("What are your 90-day goals?"),
        T("What is your revenue target?"),
        T("What one number tells you the business is healthy?"),
        L("What is your biggest bet this year?"),
        LST("What will you stop doing?")
      ]),
    S("b.challenges", "Strategy", "strategy/challenges-and-opportunities.md", "Challenges and opportunities", false,
      "", [
        L("What is the biggest challenge right now?"),
        L("What have you already tried?"),
        L("What depends on you that should not? (every decision, every client, every fire)"),
        LST("Where does your time leak?"),
        LST("What opportunities are you not using?"),
        L("Are there seasons or cycles in the business?")
      ]),
    S("b.market", "Strategy", "strategy/competitors-and-market.md", "Competitors and market", false,
      "", [
        LST("Who are your main competitors or alternatives?"),
        L("How are you different, and what do you do better?"),
        L("What do customers compare you with?"),
        L("What trends are changing your market?"),
        L("Which businesses would you like to model, and what exactly would you copy?")
      ]),

    // ---- Offers ----
    S("b.offers", "Offers", "offers/products-and-services.md", "Products and services", false,
      "List each offer with the same details.", [
        LST("List every product or service you sell."),
        L("Which is your flagship and why?"),
        L("For each offer: who is it for, what outcome does it deliver, and how is it delivered?"),
        L("What do customers buy next, or alongside?"),
        L("What is missing from your offers?"),
        L("What have you stopped selling and why?"),
        L("What guarantees or promises do you make?")
      ]),
    S("b.pricing", "Offers", "offers/pricing-and-packages.md", "Pricing and packages", false,
      "", [
        L("List your prices and packages."),
        L("How did you choose your prices?"),
        L("What discounts or payment plans do you offer?"),
        L("What are your payment terms and refund policy?"),
        L("Which offers have the best margins?"),
        L("Have you tested price changes?")
      ]),

    // ---- Customers ----
    S("b.customer", "Customers", "customers/customer-profile.md", "Ideal customer", false,
      "Go deep. This is one of the most useful pages your AI will ever read.", [
        L("Describe your ideal customer as a real person."),
        L("What is their situation when they find you?"),
        L("What do they want most?"),
        L("What is their biggest pain or frustration?"),
        L("What are their objections to buying?"),
        L("How do they decide? Who else is involved?"),
        L("Where do they spend time online and offline?"),
        L("What are they afraid of?"),
        L("Who is NOT a good fit?")
      ]),
    S("b.voiceofcustomer", "Customers", "customers/customer-voice.md", "Voice of the customer", false,
      "Use their exact words. Comments and reviews are gold.", [
        LST("Paste or list real quotes from customers."),
        LST("What questions do customers ask again and again?"),
        L("What do customers say about you when you are not in the room?"),
        L("Which words do customers use that you should use too?"),
        L("Which words should you avoid?"),
        L("What would you like to ask your customers? Who could you talk to this month?")
      ]),
    S("b.personas", "Customers", "customers/segments-and-personas.md", "Segments", false,
      "", [
        LST("What are your two to four customer groups?"),
        L("For each group: what do they need that others do not?"),
        L("Which group is most profitable?"),
        L("Which group is the most fun to work with?"),
        L("Which group do you want more of?")
      ]),

    // ---- Brand ----
    S("b.brandvoice", "Brand", "brand/voice-and-messaging.md", "Voice and messaging", false,
      "", [
        T("Tagline or one-line promise"),
        L("Write your elevator pitch."),
        L("What is your brand voice like?"),
        LST("Words and phrases you use."),
        LST("Words and phrases you never use."),
        L("Paste two examples that sound exactly like your brand."),
        L("Paste your about text and your story."),
        LST("Claims you may not make (legal or ethical).")
      ]),
    S("b.design", "Brand", "brand/design-system.md", "Design system", false,
      "Colors, fonts and graphics go into one system so everything your AI makes looks like you.", [
        LST("Brand colors (hex codes if you have them)."),
        LST("Fonts for headings and body."),
        L("Where are the logo and brand files?"),
        L("What is the style of your images and graphics?"),
        L("What is your brand personality in a few words?"),
        L("Examples of designs you love (links welcome)."),
        L("What should designs never look like?"),
        L("How should slides, social posts and documents look?")
      ]),

    // ---- Marketing ----
    S("b.marketing", "Marketing", "marketing/marketing-plan.md", "Marketing plan", false,
      "", [
        LST("Which marketing channels do you use?"),
        L("What brings in the most customers today?"),
        T("How big is your audience and email list?"),
        T("What is your marketing budget?"),
        L("What has worked and what has failed?"),
        LST("Partnerships and affiliates."),
        LST("Marketing tools you use."),
        L("What is your marketing goal for the next 90 days?")
      ]),
    S("b.content", "Marketing", "marketing/content.md", "Content", false,
      "", [
        LST("What types of content do you make?"),
        L("How often do you publish and where?"),
        LST("What are your content themes?"),
        L("Which posts did best, and why do you think they did?"),
        LST("Accounts and creators in your space worth studying."),
        L("How should your AI find ideas, for example by reading comments on top posts?"),
        L("Who approves content before it goes out?")
      ]),
    S("b.social", "Marketing", "marketing/social-and-community.md", "Social and community", false,
      "", [
        LST("Social accounts and handles."),
        L("Do you run a community? Where, and how does it work?"),
        L("How do you want to reply to comments and messages?"),
        L("What should an AI never reply to by itself?"),
        L("How do you handle trolls and complaints?")
      ]),

    // ---- Sales ----
    S("b.sales", "Sales", "sales/sales-process.md", "Sales process", false,
      "", [
        L("Describe your sales process from first contact to payment."),
        LST("Where do leads come from?"),
        L("How do you qualify a lead?"),
        L("What do you say to the common objections?"),
        L("How do you follow up, and how often?"),
        T("What is your close rate, if you know it?"),
        L("Which tool tracks your leads?"),
        L("Which sales tasks are manual and boring?")
      ]),

    // ---- Clients ----
    S("b.delivery", "Clients", "clients/delivery-and-onboarding.md", "Delivery and onboarding", false,
      "", [
        L("How do you deliver your work, from yes to done?"),
        L("How do you onboard a new client?"),
        L("What are your usual timelines and deliverables?"),
        L("What is your quality bar?"),
        L("How do you handle renewals, referrals and testimonials?"),
        L("What parts of delivery could be handed off?")
      ]),
    S("b.support", "Clients", "clients/support-and-communication.md", "Support", false,
      "", [
        LST("How do clients reach you?"),
        T("What are your support hours and target reply time?"),
        LST("Common problems and the answers to them."),
        L("When must something be escalated to you?"),
        L("What is your tone with unhappy clients?"),
        L("How do you measure satisfaction?")
      ]),

    // ---- Operations ----
    S("b.sops", "Operations", "operations/processes-and-sops.md", "Processes and SOPs", false,
      "Every repeating process is a candidate to hand off.", [
        LST("List the processes you repeat every week or month."),
        L("For the top one: what are the steps, who does them and how long does it take?"),
        L("What is the repeating unit of work (an episode, a client, a report, an order)?"),
        L("Which processes are written down already?"),
        L("Which live only in your head?"),
        L("Where do mistakes happen most?")
      ]),
    S("b.tools", "Operations", "operations/tools-and-systems.md", "Tools and systems", false,
      "Names only. Never write passwords here.", [
        LST("Tools you use, grouped by what they do."),
        L("Which tools are connected to each other, and how?"),
        L("Which tools overlap or are not used?"),
        T("What do your tools cost each month?"),
        L("Where does your data live?"),
        L("What tool do you wish you had?")
      ]),
    S("b.quality", "Operations", "operations/quality-and-checks.md", "Quality and checks", false,
      "A step is not finished until it passes its check.", [
        L("What does done look like for your main deliverable?"),
        LST("What do you always check before anything goes out?"),
        L("Could a script or another model do part of that check?"),
        L("What mistakes get through most often?"),
        L("Who signs off?"),
        L("What rules or compliance must every deliverable follow?")
      ]),
    S("b.projects", "Operations", "operations/projects-and-calendar.md", "Projects and calendar", false,
      "", [
        LST("Active projects and their deadlines."),
        L("Launches or events coming up."),
        L("What is your weekly rhythm (meetings, planning, reporting)?"),
        L("Seasonal peaks and quiet times."),
        L("What reports do you want and how often?")
      ]),

    // ---- Team ----
    S("b.team", "Team", "team/team.md", "Team", false,
      "", [
        L("List your team: name, role, strengths and hours."),
        L("Who are your contractors or agencies?"),
        L("Who decides what?"),
        LST("How does the team communicate?"),
        L("What does each person want to hand off?"),
        L("Where are the gaps in the team?")
      ]),
    S("b.hiring", "Team", "team/hiring-and-training.md", "Hiring and training", false,
      "", [
        LST("Which roles do you want to hire or contract next?"),
        L("How do you onboard new people?"),
        L("What training material exists?"),
        L("What would you like an AI to role-play for training?"),
        L("What does a great team member look like for you?")
      ]),

    // ---- Finance ----
    S("b.finance", "Finance", "finance/finance.md", "Finance", true,
      "Rough numbers only. Never write bank logins or card numbers.", [
        LST("What are your revenue streams?"),
        T("Roughly what comes in and goes out each month?"),
        L("How do you invoice and get paid?"),
        L("Which payment, accounting and bookkeeping tools do you use?"),
        L("How do you handle taxes?"),
        L("What is your cash-flow situation?"),
        L("How do you pay yourself?"),
        LST("Which finance tasks do you want handed off (invoicing, chasing payments, reports)?")
      ]),

    // ---- Legal ----
    S("b.legal", "Legal and risk", "legal/legal-and-compliance.md", "Legal and compliance", false,
      "", [
        L("What is your legal structure and where is it registered?"),
        LST("Key contracts and terms you use."),
        L("Where are your privacy policy and terms of service?"),
        LST("Licenses, insurance and trademarks."),
        L("Which regulations apply to your work?"),
        L("Which claims or advice must you never give?"),
        L("Who are your legal and tax advisors?")
      ]),

    // ---- AI for this business ----
    S("b.handoff", "AI for this business", "ai/hand-off-and-priorities.md", "Hand off and priorities", false,
      "", [
        LST("Business tasks you want to hand off."),
        LST("Your top three to hand off first."),
        LST("What must never be handed off?"),
        T("How many hours a week would that give back?"),
        L("What will you do with those hours?"),
        L("What should an AI do first, in the first week?")
      ]),
    S("b.workflows", "AI for this business", "ai/workflows-to-build.md", "Workflows to build", false,
      "Describe one repeating job. Dewey turns this into a workflow with checks.", [
        L("What is the repeating unit of work? (an episode, a client, a report, an order)"),
        L("Walk through one run from start to finish."),
        L("Where do you stop and check something before you go on?"),
        L("What stays the same every run (voice, rules, brand, structure)?"),
        L("What is new every run?"),
        L("What does done look like, and where does it go?"),
        L("Who else touches this and what do they need to find without asking you?"),
        L("Could part of it be a script instead of AI?")
      ]),
    S("b.agents", "AI for this business", "ai/agents-wanted.md", "Agents wanted", false,
      "Specialists you would like on this business. Huey, Dewey and Louie are already attached.", [
        M("Which specialists would help most?", ["Offer", "Marketing", "Sales", "Client success", "Operations", "Finance", "Research", "Support", "Other"]),
        L("For each: what should it know and what should it do?"),
        L("What must each agent ask before acting?"),
        L("What data may each see?"),
        L("Which jobs should run on a schedule?"),
        L("How should agents report to you?")
      ]),
    S("b.knowledge", "AI for this business", "ai/knowledge-and-documents.md", "Knowledge and documents", false,
      "What documents should become part of the business brain?", [
        LST("Which documents should your AI read (SOPs, decks, scripts, contracts, templates)?"),
        L("Where are they stored today?"),
        L("Which are outdated or wrong?"),
        L("Which are confidential?"),
        L("What is the single source of truth for prices, offers and policies?")
      ])
  ];

  const GROUP_ORDER_PERSONAL = ["You", "Values and mindset", "Goals", "Health", "Relationships", "Money", "Home and family life", "Work and learning", "Routines and time", "Interests and meaning", "Voice and style", "Working with AI"];
  const GROUP_ORDER_BUSINESS = ["Basics", "Strategy", "Offers", "Customers", "Brand", "Marketing", "Sales", "Clients", "Operations", "Team", "Finance", "Legal and risk", "AI for this business"];

  return { personal: personal, business: business, personalGroups: GROUP_ORDER_PERSONAL, businessGroups: GROUP_ORDER_BUSINESS };
});
