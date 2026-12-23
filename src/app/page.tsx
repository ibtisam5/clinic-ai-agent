import { Chat } from "./chat";

export const dynamic = "force-dynamic";

export default function Page() {
  return <Chat demo={process.env.AGENT_MODE !== "claude"} />;
}
