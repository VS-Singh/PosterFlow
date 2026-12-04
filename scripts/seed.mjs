// PosterFlow demo data seeder.
//   npm run seed            -> creates 4 demo users + demo posters, reviews, comments
//   npm run seed -- --reset -> deletes previous demo posters first
//
// Demo posters use generated placeholder artwork (poster_versions.demo_seed),
// so they work before Google Drive is connected. Real uploads go to Drive.
import 'dotenv/config';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}
const db = createClient(url, serviceKey, { auth: { persistSession: false } });

const DEMO_PASSWORD = process.env.DEMO_PASSWORD;

if (!DEMO_PASSWORD) {
  console.error('Missing DEMO_PASSWORD in .env.local');
  process.exit(1);
}
const users = [
  { email: 'vikash.abhi19@gmail.com',    full_name: 'Vikash Kumar',       role: 'admin',                color: '#4f46e5' },
];

async function ensureUser(u) {
  const { data: list, error: listErr } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listErr) throw listErr;
  let user = list.users.find((x) => x.email === u.email);
  if (!user) {
    const { data, error } = await db.auth.admin.createUser({
      email: u.email,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: u.full_name },
      app_metadata: { role: u.role },
    });
    if (error) throw error;
    user = data.user;
    console.log(`  created ${u.email}`);
} else {
  const { error } = await db.auth.admin.updateUserById(user.id, {
    password: DEMO_PASSWORD,
    app_metadata: { role: u.role },
  });

  if (error) throw error;
  console.log(`updated ${u.email}`);
}
  const { error: pErr } = await db
    .from('profiles')
    .upsert({ id: user.id, email: u.email, full_name: u.full_name, role: u.role, avatar_color: u.color, is_active: true });
  if (pErr) throw pErr;
  return user.id;
}

const daysAgo = (d, h = 10) => {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(h, (d * 7) % 60, 0, 0);
  return t.toISOString();
};

async function main() {
  console.log('Seeding users…');
  const ids = {};
  for (const u of users) ids[u.role] = await ensureUser(u);

if (process.argv.includes('--users-only')) {
  console.log('Admin account created. Demo posters skipped.');
  return;
}

  if (process.argv.includes('--reset')) {
    console.log('Removing previous demo posters…');
    const { data: demoVersions } = await db.from('poster_versions').select('poster_id').not('demo_seed', 'is', null);
    const posterIds = [...new Set((demoVersions || []).map((v) => v.poster_id))];
    if (posterIds.length) await db.from('posters').delete().in('id', posterIds);
    await db.from('publishing_batches').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  }

  const { count } = await db.from('poster_versions').select('id', { count: 'exact', head: true }).not('demo_seed', 'is', null);
  if ((count || 0) > 0) {
    console.log('Demo posters already present (use --reset to recreate). Done.');
    return;
  }

  console.log('Seeding posters…');
  const samples = [
    { title: 'Diwali Mega Sale',         campaign: 'Festive 2026',      platform: 'instagram', status: 'published',        day: 12, flow: 'published' },
    { title: 'New Year Countdown',       campaign: 'Festive 2026',      platform: 'facebook',  status: 'published',        day: 11, flow: 'published' },
    { title: 'Product Launch Teaser',    campaign: 'Spring Launch',     platform: 'linkedin',  status: 'final_four',       day: 4,  flow: 'final' },
    { title: 'Customer Testimonial #3',  campaign: 'Social Proof',      platform: 'instagram', status: 'final_four',       day: 3,  flow: 'final' },
    { title: 'Weekend Flash Offer',      campaign: 'Flash Deals',       platform: 'x',         status: 'manager_approved', day: 3,  flow: 'approved' },
    { title: 'Behind the Scenes',        campaign: 'Brand Story',       platform: 'instagram', status: 'reviewed',         day: 2,  flow: 'reviewed' },
    { title: 'Webinar Invitation',       campaign: 'Thought Leadership', platform: 'linkedin', status: 'changes_required', day: 2,  flow: 'changes' },
    { title: 'Summer Collection Grid',   campaign: 'Spring Launch',     platform: 'pinterest', status: 'under_review',     day: 1,  flow: 'partial' },
    { title: 'Holiday Hours Notice',     campaign: 'Operations',        platform: 'facebook',  status: 'rejected',         day: 5,  flow: 'rejected' },
    { title: 'Founder Quote Card',       campaign: 'Brand Story',       platform: 'instagram', status: 'new',              day: 0,  flow: 'new' },
    { title: 'Referral Programme',       campaign: 'Growth',            platform: 'whatsapp',  status: 'new',              day: 0,  flow: 'new' },
  ];

  // Batches: one published last week, one open now.
  const { data: oldBatch } = await db.from('publishing_batches')
    .insert({ name: 'Batch – Week 47', status: 'published', created_by: ids.admin, created_at: daysAgo(10), published_at: daysAgo(9) })
    .select().single();
  const { data: openBatch } = await db.from('publishing_batches')
    .insert({ name: 'Batch – Week 49', status: 'open', created_by: ids.admin, created_at: daysAgo(2) })
    .select().single();

  const logs = [];
  for (const [i, s] of samples.entries()) {
    const created = daysAgo(s.day, 9 + (i % 6));
    const { data: poster, error } = await db.from('posters').insert({
      title: s.title,
      campaign: s.campaign,
      platform: s.platform,
      description: `Demo poster for the ${s.campaign} campaign.`,
      caption: `${s.title} — don't miss out! Link in bio.`,
      hashtags: `#${s.campaign.replace(/\W/g, '')} #PosterFlow`,
      designer_id: ids.designer,
      // Published posters start as final_four: the DB trigger only lets
      // manager-approved / final-four posters into the publishing queue.
      status: s.flow === 'published' ? 'final_four' : s.status,
      current_version: s.flow === 'changes' ? 2 : 1,
      batch_id: s.flow === 'published' ? oldBatch.id : s.flow === 'final' ? openBatch.id : null,
      created_at: created,
    }).select().single();
    if (error) throw error;

    const versions = [];
    const nVersions = s.flow === 'changes' ? 2 : 1;
    for (let v = 1; v <= nVersions; v++) {
      const { data: ver, error: vErr } = await db.from('poster_versions').insert({
        poster_id: poster.id,
        version_number: v,
        file_name: `${s.title.toLowerCase().replace(/\W+/g, '-')}-v${v}.png`,
        mime_type: 'image/png',
        size_bytes: 480000 + i * 1000,
        width: 1080, height: 1350,
        demo_seed: `${i}-${v}`,
        notes: v > 1 ? 'Increased headline contrast and fixed logo spacing.' : '',
        uploaded_by: ids.designer,
        created_at: v === 1 ? created : daysAgo(1, 15),
      }).select().single();
      if (vErr) throw vErr;
      versions.push(ver);
    }
    const cur = versions[versions.length - 1];
    const first = versions[0];
    logs.push({ actor_id: ids.designer, action: 'poster.uploaded', entity_type: 'poster', entity_id: poster.id, poster_id: poster.id, details: { title: s.title }, created_at: created });

    const review = (role, verdict, reason, ver = cur, h = 12) => ({
      poster_id: poster.id, version_id: ver.id, reviewer_id: ids[role], reviewer_role: role, verdict, reason,
      created_at: daysAgo(Math.max(s.day - 0, 0), h),
    });
    const reviews = [];
    if (['published', 'final', 'approved', 'reviewed'].includes(s.flow)) {
      reviews.push(review('social_media_manager', 'pass', 'Caption and hashtags fit the platform.'));
      reviews.push(review('graphics_reviewer', 'pass', 'Clean typography, on-brand palette.', cur, 13));
    }
    if (s.flow === 'changes') {
      reviews.push(review('graphics_reviewer', 'suggestion', 'Headline contrast is low on the gradient; increase weight or add a scrim.', first, 11));
      reviews.push(review('social_media_manager', 'pass', 'Copy is good.', first, 12));
    }
    if (s.flow === 'partial') reviews.push(review('social_media_manager', 'pass', 'Great for Pinterest – vertical format works.'));
    if (s.flow === 'rejected') {
      reviews.push(review('social_media_manager', 'fail', 'Information is out of date for this year.'));
      reviews.push(review('graphics_reviewer', 'fail', 'Image is low-resolution and pixelated.', cur, 13));
    }
    if (reviews.length) {
      const { error: rErr } = await db.from('reviews').insert(reviews);
      if (rErr) throw rErr;
    }

    const decisions = [];
    if (['published', 'final', 'approved'].includes(s.flow)) decisions.push({ poster_id: poster.id, version_id: cur.id, manager_id: ids.admin, action: 'approve', note: 'Approved for publishing.' });
    if (['published', 'final'].includes(s.flow)) decisions.push({ poster_id: poster.id, version_id: cur.id, manager_id: ids.admin, action: 'select_final_four', note: '' });
    if (s.flow === 'rejected') decisions.push({ poster_id: poster.id, version_id: cur.id, manager_id: ids.admin, action: 'reject', note: 'Outdated content. Keep for reference only.' });
    if (decisions.length) await db.from('manager_decisions').insert(decisions);

    if (s.flow === 'published' || s.flow === 'final') {
      const isPub = s.flow === 'published';
      // Insert as queued first (trigger requires manager_approved/final_four), then mark published.
      const { data: rec, error: prErr } = await db.from('publishing_records').insert({
        batch_id: isPub ? oldBatch.id : openBatch.id, poster_id: poster.id, version_id: cur.id, selected_by: ids.admin,
      }).select().single();
      if (prErr) throw prErr;
      if (isPub) {
        await db.from('publishing_records').update({
          status: 'published', published_by: ids.admin, published_at: daysAgo(9), platform: s.platform,
        }).eq('id', rec.id);
        await db.from('posters').update({ status: 'published' }).eq('id', poster.id);
      }
    }

    const { data: c1 } = await db.from('comments').insert({
      poster_id: poster.id, version_id: cur.id, author_id: ids.graphics_reviewer,
      body: s.flow === 'rejected' ? 'Please source a higher-resolution hero image next time.' : 'Nice balance between imagery and text.',
      created_at: daysAgo(s.day, 14),
    }).select().single();
    if (c1 && i % 2 === 0) {
      await db.from('comments').insert({
        poster_id: poster.id, version_id: cur.id, parent_id: c1.id, author_id: ids.designer,
        body: 'Thanks! Noted for the next iteration.', created_at: daysAgo(s.day, 15),
      });
    }
  }

  await db.from('activity_logs').insert(logs);
  console.log('Admin account setup complete.');
  console.log(`Admin email: ${users[0].email}`);
}

main().catch((e) => {
  console.error('Seed failed:', e.message || e);
  process.exit(1);
});
