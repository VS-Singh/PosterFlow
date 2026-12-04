import { NextResponse } from 'next/server';
import { handleApi, ApiError } from '@/lib/auth';
import { requirePermission } from '@/lib/access';
import { TASKS, runTask, type Task } from '@/lib/maintenance';

export const runtime = 'nodejs';
export const maxDuration = 300;

/** POST { task: 'backup' | 'mirrors' | 'verify' | 'archive' } → run it now (Manage portal settings). */
export const POST = handleApi(async (req: Request) => {
  const { profile } = await requirePermission('manage_settings');
  const body = await req.json().catch(() => ({}));
  const task = body.task as Task;
  if (!TASKS.includes(task)) throw new ApiError(400, 'Unknown task.');
  const result = await runTask(task, { actorId: profile.id, trigger: 'manual', deadlineMs: Date.now() + 240_000 });
  if (!result.ok) throw new ApiError(502, result.error);
  return NextResponse.json(result);
});
