import { TaskWorkspace } from "@/ui/TaskWorkspace";

export default async function TaskWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TaskWorkspace taskId={id} />;
}
