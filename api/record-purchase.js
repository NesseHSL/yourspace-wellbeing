export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Kept in this file because the Vercel plan allows 12 functions and all 12 are used.
  if (req.body?.action === 'redeem-code') return redeemCode(req, res);

  const { sessionId, userId } = req.body;

  // Price ID → programme details
  const PROGRAMMES = {
    'price_1TKgTb3qlwzbgcp90SbfgCx6': { id: 'prehab',         name: 'YourSpace Pre-Hab',  days: 90,  type: 'one-off' },
    'price_1TKgUA3qlwzbgcp9ri4kF42a': { id: 'sofa-to-studio', name: 'Sofa to Studio',      days: 90,  type: 'one-off' },
    'price_1TKgVa3qlwzbgcp90PqK6EvG': { id: 'home-studio',    name: 'The Home Studio',     days: 30,  type: 'subscription' },
    'price_1TKgVa3qlwzbgcp9Bjt9s6yg': { id: 'home-studio',    name: 'The Home Studio',     days: 365, type: 'subscription' },
    'price_1U7zGl3qlwzbgcp9sNjlcIYu': { id: 'all-access',     name: 'All Access',          days: 30,  type: 'subscription' },
    'price_1U3wIK3qlwzbgcp9oC7W1lps': { id: 'nutrition-guide', name: 'The Menu',  days: 30,  type: 'subscription' },
    'price_1UQoBh3qlwzbgcp9xPlLPX0o': { id: 'bundle', name: 'Home Studio + The Menu', days: 30, type: 'subscription' },
    // Restore: £24.99 one-off. 6 months (not 90 days like Pre-Hab/Sofa to
    // Studio) because some videos are for 12+ weeks postpartum and new
    // mums often can't start straight away.
    'price_1UIps13qlwzbgcp9gNC6N4Aj': { id: 'restore', name: 'Restore', days: 183, type: 'one-off', opensOn: '2026-10-12' },
  };

  // All Access unlocks all of these.
  // Back to It isn't listed here — it's free to join for any account, so
  // there's nothing for a purchase to unlock (see back-to-it-tracker.html).
  const ALL_ACCESS_PROGRAMMES = [
    { id: 'prehab',               name: 'YourSpace Pre-Hab' },
    { id: 'sofa-to-studio',       name: 'Sofa to Studio' },
    { id: 'home-studio',          name: 'The Home Studio' },
    { id: 'nutrition-guide',      name: 'The Menu' },
    { id: 'restore',              name: 'Restore' },
    { id: 'health-claim-checker', name: 'Health Claim Checker' },
  ];

  try {
    // Verify payment with Stripe
    const stripeRes = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${sessionId}`,
      { headers: { 'Authorization': `Bearer ${process.env.STRIPE_SECRET_KEY}` } }
    );
    const session = await stripeRes.json();

    // 'no_payment_required' occurs when a 100% coupon brings the total to £0
    const validStatuses = ['paid', 'no_payment_required'];
    if (!validStatuses.includes(session.payment_status)) {
      return res.status(400).json({ error: 'Payment not completed' });
    }

    const priceId    = session.metadata?.price_id;
    const programme  = PROGRAMMES[priceId];

    if (!programme) {
      return res.status(400).json({ error: 'Unknown programme' });
    }

    const resolvedUserId  = userId || session.metadata?.user_id;
    const stripePaymentId = session.subscription || session.payment_intent;
    const purchasedAt     = new Date().toISOString();

    const supabaseHeaders = {
      'apikey':        process.env.SUPABASE_PUBLISHABLE_KEY,
      'Authorization': `Bearer ${process.env.SUPABASE_SECRET_SERVICE_KEY}`,
      'Content-Type':  'application/json',
      'Prefer':        'return=minimal',
    };

    // So the purchases table shows who bought something, not just a UUID.
    const { email: userEmail, name: userName } = await getUserInfo(resolvedUserId, supabaseHeaders);

    // ── ALL ACCESS ────────────────────────────────────────────────────
    // Record one purchase row per unlocked programme.
    // Only the first row carries the real amount_paid; the rest are £0
    // so the purchase history can show one consolidated "All Access" entry.
    if (programme.id === 'all-access') {
      // Home Studio and Pre-Hab renew with the subscription (see the
      // invoice.paid handler in api/stripe-webhook.js). Sofa to Studio is a
      // one-time onboarding programme — it gets a fixed window instead and
      // is deliberately excluded from that renewal so it doesn't run forever
      // alongside an ongoing All Access subscription.
      const SOFA_TO_STUDIO_CAP_DAYS = 60;

      const subscriptionExpiresAt = new Date();
      subscriptionExpiresAt.setDate(subscriptionExpiresAt.getDate() + 30);
      const subscriptionExpiresAtStr = subscriptionExpiresAt.toISOString();

      const sofaExpiresAt = new Date();
      sofaExpiresAt.setDate(sofaExpiresAt.getDate() + SOFA_TO_STUDIO_CAP_DAYS);
      const sofaExpiresAtStr = sofaExpiresAt.toISOString();

      const totalPaid = session.amount_total / 100;

      const rows = ALL_ACCESS_PROGRAMMES.map((p, i) => ({
        user_id:          resolvedUserId,
        user_email:       userEmail,
        user_name:        userName,
        programme_id:     p.id,
        programme_name:   p.name,
        amount_paid:      i === 0 ? totalPaid : 0,
        currency:         session.currency,
        purchased_at:     purchasedAt,
        expires_at:       p.id === 'sofa-to-studio' ? sofaExpiresAtStr : subscriptionExpiresAtStr,
        stripe_payment_id: stripePaymentId,
        is_active:        true,
        access_type:      'all-access',
      }));

      const supabaseRes = await fetch(
        `${process.env.SUPABASE_URL}/rest/v1/purchases`,
        { method: 'POST', headers: supabaseHeaders, body: JSON.stringify(rows) }
      );

      if (!supabaseRes.ok) {
        const errText = await supabaseRes.text();
        console.error('Supabase error (All Access):', errText);
        throw new Error(`Supabase All Access insert failed: ${errText}`);
      }

      await notifyAdmin(
        'New YourSpace purchase — All Access',
        `<p>New <strong>All Access</strong> purchase: <strong>£${totalPaid.toFixed(2)} ${session.currency?.toUpperCase()}</strong></p>`
      );

      return res.status(200).json({ success: true, programme: 'All Access' });
    }

    // ── HOME STUDIO + THE MENU BUNDLE ────────────────────────────────
    // Two entitlement rows sharing one subscription id, so the invoice.paid
    // webhook renews both (it already covers home-studio and nutrition-guide).
    // access_type 'bundle' identifies bundle rows (e.g. for the dashboard).
    if (programme.id === 'bundle') {
      const bundleExpires = new Date();
      bundleExpires.setDate(bundleExpires.getDate() + programme.days);
      const rows = [
        { programme_id: 'home-studio',     programme_name: 'The Home Studio' },
        { programme_id: 'nutrition-guide', programme_name: 'The Menu' },
      ].map((p, i) => ({
        user_id:           resolvedUserId,
        user_email:        userEmail,
        user_name:         userName,
        programme_id:      p.programme_id,
        programme_name:    p.programme_name,
        amount_paid:       i === 0 ? session.amount_total / 100 : 0,
        currency:          session.currency,
        purchased_at:      purchasedAt,
        expires_at:        bundleExpires.toISOString(),
        stripe_payment_id: stripePaymentId,
        is_active:         true,
        access_type:       'bundle',
      }));

      const supabaseRes = await fetch(
        `${process.env.SUPABASE_URL}/rest/v1/purchases`,
        { method: 'POST', headers: supabaseHeaders, body: JSON.stringify(rows) }
      );
      if (!supabaseRes.ok) {
        const errText = await supabaseRes.text();
        console.error('Supabase error (bundle):', errText);
        throw new Error('Failed to record purchase');
      }

      await notifyAdmin(
        'New YourSpace purchase — Home Studio + The Menu',
        `<p>New <strong>Home Studio + The Menu</strong> subscription: <strong>£${(session.amount_total / 100).toFixed(2)} ${session.currency?.toUpperCase()}</strong></p>`
      );

      return res.status(200).json({ success: true, programme: programme.name });
    }

    // ── SINGLE PROGRAMME ─────────────────────────────────────────────
    // Pre-orders (programme.opensOn in the future) get their full access
    // window counted from launch day, not from the day they paid.
    const opensOn   = programme.opensOn ? new Date(`${programme.opensOn}T00:00:00Z`) : null;
    const isPreOrder = opensOn && opensOn > new Date();
    const expiresAt = isPreOrder ? new Date(opensOn) : new Date();
    expiresAt.setDate(expiresAt.getDate() + programme.days);
    const expiresAtStr = expiresAt.toISOString();

    const rows = [{
      user_id:          resolvedUserId,
      user_email:       userEmail,
      user_name:        userName,
      programme_id:     programme.id,
      programme_name:   programme.name,
      amount_paid:      session.amount_total / 100,
      currency:         session.currency,
      purchased_at:     purchasedAt,
      expires_at:       expiresAtStr,
      stripe_payment_id: stripePaymentId,
      is_active:        true,
    }];

    // Sofa to Studio advertises the nutrition guide as part of its price —
    // bundle it in free, same access window as the programme itself.
    if (programme.id === 'sofa-to-studio') {
      rows.push({
        user_id:          resolvedUserId,
        user_email:       userEmail,
        user_name:        userName,
        programme_id:     'nutrition-guide',
        programme_name:   'The Menu',
        amount_paid:      0,
        currency:         session.currency,
        purchased_at:     purchasedAt,
        expires_at:       expiresAtStr,
        stripe_payment_id: stripePaymentId,
        is_active:        true,
        access_type:      'sofa-to-studio-bundle',
      });
    }

    const supabaseRes = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/purchases`,
      { method: 'POST', headers: supabaseHeaders, body: JSON.stringify(rows) }
    );

    if (!supabaseRes.ok) {
      const errText = await supabaseRes.text();
      console.error('Supabase error:', errText);
      throw new Error('Failed to record purchase');
    }

    await notifyAdmin(
      `New YourSpace ${isPreOrder ? 'pre-order' : 'purchase'} — ${programme.name}`,
      `<p>New <strong>${programme.name}</strong> ${isPreOrder ? 'pre-order' : 'purchase'}: <strong>£${(session.amount_total / 100).toFixed(2)} ${session.currency?.toUpperCase()}</strong></p>`
    );

    return res.status(200).json({
      success: true,
      programme: programme.name,
      opensOn: isPreOrder ? programme.opensOn : null,
    });

  } catch (error) {
    console.error('Record purchase error:', error);
    return res.status(500).json({ error: error.message, detail: error.stack });
  }
}

async function getUserInfo(userId, supabaseHeaders) {
  try {
    const res = await fetch(`${process.env.SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
      headers: supabaseHeaders,
    });
    if (!res.ok) return { email: null, name: null };
    const user = await res.json();
    return {
      email: user.email || null,
      name:  [user.user_metadata?.first_name, user.user_metadata?.last_name].filter(Boolean).join(' ') || null,
    };
  } catch (err) {
    console.error('Failed to look up user info:', err.message);
    return { email: null, name: null };
  }
}

async function notifyAdmin(subject, html) {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'YourSpace <notifications@yourspacewellbeing.com>',
        to: process.env.NOTIFY_EMAIL,
        subject,
        html,
      }),
    });
    // Resend rejecting the request (bad API key, bad `to` address, etc.)
    // comes back as a normal HTTP response, not a thrown error - without
    // this check a failure here was completely invisible, anywhere.
    if (!res.ok) {
      console.error('Notification email rejected by Resend:', res.status, await res.text());
    }
  } catch (err) {
    console.error('Notification email failed:', err);
  }
}

// ── ACCESS CODE ──────────────────────────────────────────────────────
// Unlocks The Menu for Strong Body, Strong Bones clients with an access code.
// The code itself lives in Vercel (BONES_ACCESS_CODE), never in this repo,
// because the repo is public.
const CODE_ACCESS_TYPE = 'bones-code';
const CODE_ACCESS_ENDS = '2027-03-14T23:59:59Z'; // a week after the programme ends
const CODE_MAX_USES = 8; // 6 places, plus a test and a spare

const cleanCode = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function redeemCode(req, res) {
  const expected = cleanCode(process.env.BONES_ACCESS_CODE);
  if (!expected) {
    console.error('BONES_ACCESS_CODE is not set');
    return res.status(500).json({ error: "Access codes aren't switched on yet. Please let the HerSpace team know." });
  }

  try {
    // Trust the signed-in session, not a user id sent by the browser.
    const userRes = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
      headers: {
        'apikey': process.env.SUPABASE_PUBLISHABLE_KEY,
        'Authorization': req.headers.authorization || '',
      },
    });
    if (!userRes.ok) return res.status(401).json({ error: 'Please sign in again, then re-enter your code.' });
    const user = await userRes.json();

    if (cleanCode(req.body?.code) !== expected) {
      return res.status(400).json({ error: "That code isn't right. Please check it and try again, or let the HerSpace team know." });
    }
    if (new Date() > new Date(CODE_ACCESS_ENDS)) {
      return res.status(400).json({ error: 'This code has expired.' });
    }

    const headers = {
      'apikey':        process.env.SUPABASE_PUBLISHABLE_KEY,
      'Authorization': `Bearer ${process.env.SUPABASE_SECRET_SERVICE_KEY}`,
      'Content-Type':  'application/json',
    };
    const table = `${process.env.SUPABASE_URL}/rest/v1/purchases`;

    const usedRes = await fetch(`${table}?access_type=eq.${CODE_ACCESS_TYPE}&select=user_id`, { headers });
    if (!usedRes.ok) throw new Error(`Could not count code uses: ${await usedRes.text()}`);
    const used = await usedRes.json();

    if (used.some(row => row.user_id === user.id)) return res.status(200).json({ success: true });
    if (used.length >= CODE_MAX_USES) {
      console.error('BONES_ACCESS_CODE has reached its limit');
      return res.status(400).json({ error: 'This code has been used by everyone it was made for. Please let the HerSpace team know.' });
    }

    const name = [user.user_metadata?.first_name, user.user_metadata?.last_name].filter(Boolean).join(' ') || null;
    const insertRes = await fetch(table, {
      method: 'POST',
      headers: { ...headers, 'Prefer': 'return=minimal' },
      body: JSON.stringify([{
        user_id:        user.id,
        user_email:     user.email || null,
        user_name:      name,
        programme_id:   'nutrition-guide',
        programme_name: 'The Menu',
        amount_paid:    0,
        currency:       'gbp',
        purchased_at:   new Date().toISOString(),
        expires_at:     CODE_ACCESS_ENDS,
        is_active:      true,
        access_type:    CODE_ACCESS_TYPE,
      }]),
    });
    if (!insertRes.ok) throw new Error(`Could not save access: ${await insertRes.text()}`);

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('Redeem code error:', error);
    return res.status(500).json({ error: "Something went wrong. Please try again, or let the HerSpace team know." });
  }
}
