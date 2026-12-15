import type { Metadata } from "next";

import { NewTaskWizard } from "@/ui/NewTaskWizard";

export const metadata: Metadata = {
  title: "New Task",
};

export default function NewTaskPage() {
  return <NewTaskWizard />;
}
