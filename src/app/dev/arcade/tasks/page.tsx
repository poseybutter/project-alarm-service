import { notFound } from "next/navigation";
import { TasksFixtureScreen } from "@/features/tasks/dev/TasksFixtureScreen";

/** 업무 화면 견본 — 로컬(next dev)에서만 열린다. 견본 데이터만 쓰고 운영 DB 를 읽거나 쓰지 않는다 */
export default function TasksFixturePage() {
    if (process.env.NODE_ENV === "production") notFound();
    return <TasksFixtureScreen />;
}
