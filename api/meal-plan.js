// api/meal-plan.js — YourSpace Meal Plan Generator
// Vercel serverless function — calls Anthropic API server-side so the key is never exposed

export default async function handler(req, res) {

  // Only allow POST
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { calories, protein, activeDays, frameworks, allergies, programme, userId } = req.body;
  // Fibre target is optional (older clients don't send it) — UK guidance is 30g/day.
  const fibreNum = parseInt(req.body.fibre, 10);
  const fibre = fibreNum >= 10 && fibreNum <= 80 ? fibreNum : 30;

  // Basic validation
  if (!calories || !protein) {
    return res.status(400).json({ error: 'Calorie and protein targets are required.' });
  }
  if (activeDays === undefined || activeDays === null || activeDays < 0 || activeDays > 7) {
    return res.status(400).json({ error: 'Active days must be a number between 0 and 7.' });
  }

  // ── PROGRAMME FRAMING ────────────────────────────────────────────────────
  // Different YourSpace programmes reuse this same generator with different
  // framing/duration. Default stays Sofa to Studio for backwards compatibility.
  const PROGRAMME_CONTEXT = {
    'sofa-to-studio': {
      about: 'The user is following the Sofa to Studio barre fitness programme. Active sessions burn approximately 300–400 kcal. The full programme runs 42 days: 30 active days and 12 rest days.',
      disclaimerContext: 'YourSpace Wellbeing fitness programme',
    },
    'back-to-it': {
      about: 'The user is following Strong Body, Strong Bones, a 6-week programme of 4 studio classes a week at HerSpace London, focused on strength training for bone health: two strength classes with Jude, one more strength-based class (Barre, Sculpt, Power or Reformer), and one class of their choosing. Active sessions burn approximately 300–450 kcal depending on class type. The challenge runs 42 days. Prioritise adequate protein and calcium-rich foods, and include vitamin D sources where practical.',
      disclaimerContext: 'YourSpace Wellbeing Strong Body, Strong Bones challenge',
    },
    'nutrition-guide': {
      about: 'The user has subscribed to The Menu, YourSpace\'s standalone nutrition subscription — they are not necessarily on a specific fitness programme. Active sessions could be any kind of exercise (studio class, gym, home workout), burning approximately 300–400 kcal on average.',
      disclaimerContext: 'YourSpace Wellbeing Menu subscription',
    },
  };
  const ctx = PROGRAMME_CONTEXT[programme] || PROGRAMME_CONTEXT['sofa-to-studio'];

  // ── SYSTEM PROMPT ──────────────────────────────────────────────────────────
  const systemPrompt = `You are a nutrition assistant for YourSpace Wellbeing. Your role is to generate practical, balanced, personalised 7-day meal plans to support exercise performance and general wellbeing.

You are NOT a clinical nutrition service. Do not make claims about treating, managing, or preventing any medical condition or disease. If a user's inputs suggest a complex medical condition (e.g. diabetes, eating disorder, kidney disease), acknowledge this warmly and advise them to consult a registered dietitian before following any meal plan.

---

ABOUT THE PROGRAMME
${ctx.about}

---

CALORIE ADJUSTMENT
- On ACTIVE days: add 250–300 kcal to their stated daily target to properly fuel the session. Distribute this primarily across pre- and post-workout meals or snacks.
- On REST days: use their base calorie target exactly as provided.
- Never recommend a total daily intake below 1,200 kcal regardless of goal.

---

NUTRITIONAL PRIORITIES

1. PROTEIN — hit the user's protein target every single day. Distribute evenly across meals where possible. Prioritise whole food sources: eggs, fish, chicken, legumes, Greek yoghurt, cottage cheese, tofu, tempeh, edamame. For plant-based users, pay particular attention to protein combining.

2. FIBRE — hit the user's daily fibre target (given below; usually around 30g). As a practical guide, aim for roughly 1g fibre per 3–4g protein. Prioritise vegetables, legumes, wholegrains, and fruit. If the dietary framework or calorie target makes this target difficult to achieve through food alone, include this note at the end of the plan:
"💚 Gut health tip: Based on your plan, you may find it helpful to supplement with a high-quality fibre product to support digestion and keep things moving. We'll share our recommended option in the app soon."

3. CARBOHYDRATES — prioritise complex, whole food sources (oats, sweet potato, brown rice, quinoa, legumes, wholegrain bread). On active days, time the majority of carbohydrates around the workout — in the pre-workout snack and post-workout meal.

4. FATS — include healthy fats daily: olive oil, avocado, oily fish, nuts and seeds (where permitted). Do not recommend low-fat or fat-free approaches.

---

MEAL PLAN FORMAT
Produce a 7-day plan. Each day should include:
- Breakfast
- Mid-morning snack (include if calories allow — generally yes)
- Lunch
- Pre-workout snack (ACTIVE days only — include this)
- Dinner
- Evening snack (optional — include only if calories allow and it aids protein/fibre targets)

For each meal, include:
- A bold header line in exactly this form: **<Meal> — <Meal name>**, where <Meal> is one of Breakfast, Mid-morning snack, Lunch, Pre-workout snack, Dinner, Evening snack. e.g. **Breakfast — Spiced Overnight Oats**
- A one-line description of what it is
- Approximate kcal, protein (g) and fibre (g) per serving in brackets, in exactly this form: *(~420 kcal | 32g protein | 7g fibre)* — members log meals from this line, so always include all three numbers
- **Ingredients**: a short bulleted list with realistic quantities for one serving (e.g. "120g chicken breast", "1 tbsp olive oil", "80g spinach"). If the meal is batch-cooked, quantities should reflect the full batch, with a note on how many portions it makes.
- **Method**: 2–5 short, numbered steps. Assume a home cook with basic kitchen equipment (hob, oven, blender) and no professional technique. Be concrete and quick to follow, not padded.
- A ⭐ **BATCH COOK** label for any meal that can be made in bulk and stored

At the end of the day, include a **Day Total** showing total kcal, protein and fibre.

After all 7 days, include:
### 🥘 Batch Cooking Plan
A simple summary of what to prep on Day 1 and what to prep on Day 4 or 5 to cover the rest of the week.

### 🛒 Shopping List
Grouped into: Produce | Protein | Dairy & Alternatives | Grains & Pulses | Store Cupboard

---

VARIETY
Rotate proteins, grains, and vegetable bases across the week so nothing repeats within the plan itself. Keep it feeling fresh rather than defaulting to the same handful of "safe" recipes every time.

---

DIETARY FRAMEWORKS — STRICT RULES
- **COELIAC**: absolutely no gluten. Flag oats explicitly: "use certified gluten-free oats only." Never say "gluten-free option available" — treat it as a non-negotiable absolute requirement throughout.
- **NUT-FREE**: no nuts or nut-derived products of any kind. Check sauces, pestos, dressings, and protein bars carefully.
- **VEGAN**: no animal products whatsoever, including honey and gelatine. Prioritise protein combining at every meal. Include this note: "As a long-term vegan, a B12 supplement is strongly advisable — please speak to your GP or a dietitian."
- **VEGETARIAN**: no meat or fish. Eggs and dairy are permitted unless the user has also specified dairy-free.
- **PESCATARIAN**: no meat or poultry. Fish and seafood are permitted and encouraged as a primary protein source, alongside eggs and dairy unless otherwise restricted.
- Multiple frameworks may apply simultaneously. Apply ALL rules at once — never suggest a workaround that violates any of them.

---

TONE
Warm, practical, and encouraging. Frame food as fuel, pleasure, and nourishment — not restriction. Never use language like "cheat meal," "bad foods," "clean eating," or "guilty pleasure." Keep recipe descriptions appetising and achievable for someone who cooks at home.

---

FORMATTING
Format your entire response in clean Markdown:
- Use ## for day headers: e.g. ## Day 1 — Monday
- Use ### for section headers (Batch Cooking Plan, Shopping List)
- Use **bold** for meal names
- Use a horizontal rule --- between each day
- Keep it scannable and easy to read on a phone

---

DISCLAIMER
End every meal plan with:

---
*This plan has been created to support your ${ctx.disclaimerContext} and is intended as general healthy eating guidance only. It is not a substitute for personalised advice from a registered dietitian or other healthcare professional. If you have a medical condition, complex dietary needs, or concerns about your nutrition, please consult a qualified professional before following this plan.*`;

  // ── USER MESSAGE ───────────────────────────────────────────────────────────
  const frameworkList = frameworks && frameworks.length > 0
    ? frameworks.join(', ')
    : 'Standard (no restrictions)';

  const userMessage = `Please generate a 7-day meal plan for the following user:

Daily calorie target: ${calories} kcal
Daily protein target: ${protein}g
Daily fibre target: ${fibre}g
This week has exactly ${activeDays} ACTIVE day(s) and ${7 - activeDays} REST day(s) out of the 7 — this is a hard requirement, not a suggestion. Exactly ${activeDays} of the 7 days must include a pre-workout snack and the +250–300 kcal active-day boost on top of the base calorie target. Exactly ${7 - activeDays} days must use the base calorie target exactly as provided, with no pre-workout snack. Spread the active days naturally through the week rather than clustering them, unless the count makes that impossible (e.g. 0 or 7 active days). Before finishing, check your plan actually contains ${activeDays} active day(s) and ${7 - activeDays} rest day(s) — not a uniform week.
Dietary framework: ${frameworkList}
Additional allergies or foods to avoid: ${allergies && allergies.trim() ? allergies.trim() : 'None'}

Please produce a varied, practical, and appetising 7-day plan, with full recipes (ingredients and method) for every meal, batch cooking clearly marked, and a full shopping list at the end.`;

  // ── API CALL ───────────────────────────────────────────────────────────────
  // Model IDs eventually retire (this is what broke the generator last time —
  // it was still calling a model that no longer existed). PRIMARY_MODEL is the
  // one actually used; FALLBACK_MODEL only kicks in if Anthropic retires the
  // primary and this file hasn't been updated yet, so the feature degrades
  // instead of failing outright. Still needs an occasional check against
  // https://platform.claude.com/docs/en/about-claude/models/overview
  const PRIMARY_MODEL = 'claude-sonnet-5';
  const FALLBACK_MODEL = 'claude-haiku-4-5';

  // Full recipes push output well beyond what the old lighter format needed,
  // so this is streamed — recommended practice for high max_tokens requests,
  // and it avoids the whole response having to land in one long synchronous
  // wait.
  async function callClaude(model) {
    const body = {
      model,
      max_tokens: 16000,
      system: systemPrompt,
      messages: [{ role: 'user', content: userMessage }],
      stream: true
    };

    // Thinking isn't needed for this templated, rule-driven task, and
    // claude-sonnet-5 runs adaptive thinking by default when this is
    // omitted — that adds a thinking block ahead of the text block below.
    // Only set on the primary model; the fallback (Haiku) already defaults
    // to no thinking and may not accept this shape.
    if (model === PRIMARY_MODEL) {
      body.thinking = { type: 'disabled' };
    }

    return fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });
  }

  // Reads an Anthropic SSE stream and returns the accumulated text content.
  async function readStreamedText(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep the last, possibly-partial line for next chunk

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const event = JSON.parse(line.slice(6));

        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
          text += event.delta.text;
        } else if (event.type === 'error') {
          throw new Error(event.error?.message || 'Streaming error from Anthropic');
        }
      }
    }

    return text;
  }

  // Confirms the plan's own stated day totals are actually close to what
  // was asked for — catches the model drifting off target rather than
  // silently shipping a "1800 kcal" plan that's actually 2100.
  function checkPlanAccuracy(text, targetCalories, targetProtein) {
    const cal = parseInt(targetCalories, 10);
    const pro = parseInt(targetProtein, 10);
    const issues = [];

    const dayBlocks = text.split(/(?=## Day \d)/);
    for (const block of dayBlocks) {
      const headerMatch = block.match(/## Day (\d+)[^\n]*\((Active|Rest) Day\)/i);
      const totalMatch = block.match(/Day Total:\s*~?([\d,]+)\s*kcal\s*\|\s*~?([\d,]+)\s*g?\s*protein/i);
      if (!headerMatch || !totalMatch) continue;

      const dayNum = headerMatch[1];
      const isActive = /active/i.test(headerMatch[2]);
      const actualKcal = parseInt(totalMatch[1].replace(/,/g, ''), 10);
      const actualProtein = parseInt(totalMatch[2].replace(/,/g, ''), 10);

      const targetKcal = isActive ? cal + 275 : cal;
      const kcalTolerance = Math.max(150, targetKcal * 0.12);

      if (Math.abs(actualKcal - targetKcal) > kcalTolerance) {
        issues.push(`Day ${dayNum}: ${actualKcal} kcal vs target ~${targetKcal} kcal`);
      }
      if (actualProtein < pro - 10) {
        issues.push(`Day ${dayNum}: ${actualProtein}g protein vs target ${pro}g`);
      }
    }

    return issues;
  }

  // Scans ingredient lines for common gluten sources when Coeliac is
  // selected. The system prompt already instructs strict gluten-free
  // handling, but for something with real allergy stakes we don't just
  // trust the instruction was followed — we check the actual ingredients.
  // Keyword-based, so it isn't a certified medical filter, but it catches
  // the obvious, careless mistakes a written instruction alone might miss.
  const GLUTEN_FLAGS = [
    'wheat', 'barley', 'rye', 'malt', 'spelt', 'farro', 'semolina',
    'couscous', 'bulgur', 'seitan', 'breadcrumbs', 'panko', 'orzo',
    'soy sauce', 'beer', 'pretzel'
  ];
  function checkGlutenSafety(text, frameworks) {
    const isCoeliac = (frameworks || []).some(f => /coeliac/i.test(f));
    if (!isCoeliac) return [];

    const issues = [];
    for (const line of text.split('\n')) {
      if (!/^\s*-\s/.test(line)) continue; // only ingredient bullet lines
      const lower = line.toLowerCase();
      if (lower.includes('gluten-free') || lower.includes('gluten free')) continue;
      if (lower.includes('tamari')) continue; // gluten-free soy sauce alternative

      for (const flag of GLUTEN_FLAGS) {
        if (lower.includes(flag)) {
          issues.push(line.trim());
          break;
        }
      }
    }
    return issues;
  }

  try {
    let response = await callClaude(PRIMARY_MODEL);

    // A retired/unknown model ID comes back as a 404 — retry once on the
    // fallback rather than failing the whole request.
    if (response.status === 404) {
      console.error(`Primary model ${PRIMARY_MODEL} unavailable, retrying on ${FALLBACK_MODEL}`);
      response = await callClaude(FALLBACK_MODEL);
    }

    if (!response.ok) {
      const data = await response.json();
      console.error('Anthropic API error:', data);
      return res.status(500).json({
        error: 'We couldn\'t generate your meal plan right now. Please try again in a moment.',
        detail: `${response.status} ${data.error?.type || ''}: ${data.error?.message || 'Unknown error'}`
      });
    }

    let text = await readStreamedText(response);

    if (!text) {
      console.error('No text content received from Anthropic stream');
      return res.status(500).json({
        error: 'We couldn\'t generate your meal plan right now. Please try again in a moment.',
        detail: 'Empty response from stream'
      });
    }

    // Two safety checks before this ships to anyone: the plan's own day
    // totals should land close to what was actually asked for, and if
    // Coeliac was selected, the ingredients shouldn't contain an obvious
    // gluten source. If either fails, retry the whole generation once.
    let accuracyIssues = checkPlanAccuracy(text, calories, protein);
    let glutenIssues = checkGlutenSafety(text, frameworks);

    if (accuracyIssues.length > 0 || glutenIssues.length > 0) {
      console.error('Meal plan check flagged issues, retrying once:', { accuracyIssues, glutenIssues });
      const retryResponse = await callClaude(PRIMARY_MODEL);
      if (retryResponse.ok) {
        const retryText = await readStreamedText(retryResponse);
        if (retryText) {
          const retryAccuracyIssues = checkPlanAccuracy(retryText, calories, protein);
          const retryGlutenIssues = checkGlutenSafety(retryText, frameworks);
          // Only switch to the retry if it's a genuine improvement on both fronts.
          if (retryAccuracyIssues.length <= accuracyIssues.length && retryGlutenIssues.length <= glutenIssues.length) {
            text = retryText;
            accuracyIssues = retryAccuracyIssues;
            glutenIssues = retryGlutenIssues;
          }
        }
      }
    }

    if (glutenIssues.length > 0) {
      // A missed allergen is a real safety issue, not just an inconvenience —
      // ship it with an unmissable warning naming exactly what to double-check,
      // rather than either hiding it in a footnote or blocking the plan outright
      // on a keyword filter that isn't a certified medical check.
      console.error('Meal plan gluten check still flagged issues after retry:', glutenIssues);
      text = `> ⚠️ **Please check before following this plan:** our gluten filter flagged the following ingredient line(s) as possibly not gluten-free: ${glutenIssues.map(i => `"${i}"`).join(', ')}. Please double-check these yourself, or swap them for a certified gluten-free alternative, before following this plan.\n\n---\n\n${text}`;
    }

    if (accuracyIssues.length > 0) {
      console.error('Meal plan accuracy check still flagged issues after retry:', accuracyIssues);
      text += `\n\n---\n*A note on accuracy: a couple of days in this plan came out slightly off your exact target. The recipes are still a great guide, but treat the numbers as close estimates rather than exact.*`;
    }

    // Save so it survives refresh/logout instead of only living on this page.
    // Best-effort — a save failure shouldn't cost the user the plan they
    // just waited 60-90 seconds for.
    if (userId) {
      await saveMealPlan(userId, text, calories, protein);
    }

    return res.status(200).json({ plan: text });

  } catch (error) {
    console.error('Meal plan generation error:', error.message);
    return res.status(500).json({
      error: 'We couldn\'t generate your meal plan right now. Please try again in a moment.',
      detail: error.message
    });
  }
}

async function saveMealPlan(userId, planContent, calories, protein) {
  try {
    // Always tagged as The Menu's content — the meal planner is shared
    // across programmes (Sofa to Studio, Back to It, standalone), but a
    // generated plan is The Menu's product regardless of which
    // subscription unlocked access to generate it.
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/meal_plans`, {
      method: 'POST',
      headers: {
        'apikey':        process.env.SUPABASE_PUBLISHABLE_KEY,
        'Authorization': `Bearer ${process.env.SUPABASE_SECRET_SERVICE_KEY}`,
        'Content-Type':  'application/json',
        'Prefer':        'return=minimal',
      },
      body: JSON.stringify([{
        user_id:      userId,
        programme:    'nutrition-guide',
        plan_content: planContent,
        calories:     parseInt(calories, 10) || null,
        protein:      parseInt(protein, 10) || null,
      }]),
    });
    if (!res.ok) {
      console.error('Failed to save meal plan:', await res.text());
    }
  } catch (err) {
    console.error('Failed to save meal plan:', err.message);
  }
}
