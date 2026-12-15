import { TaskReport } from "@/ui/report/TaskReport";

export default async function TaskReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TaskReport taskId={id} />;
}
