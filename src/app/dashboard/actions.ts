"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { isAdmin } from "@/lib/admin";
import { cancelBooking, completeHandoff, dismissQuestion } from "@/lib/store";

// Server actions can be posted to any route, so each one checks access itself.
async function run(change: (id: string) => Promise<unknown>, id: string) {
  if (!isAdmin((await headers()).get("authorization"))) throw new Error("Unauthorized");
  await change(String(id));
  revalidatePath("/dashboard");
}

export async function cancelBookingAction(id: string) {
  await run(cancelBooking, id);
}

export async function completeHandoffAction(id: string) {
  await run(completeHandoff, id);
}

export async function dismissQuestionAction(id: string) {
  await run(dismissQuestion, id);
}
