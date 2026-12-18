import "server-only";
import { notFound } from "next/navigation";
import { AppError } from "@/server/http/errors";

/** For server pages that call the service directly: its 404 (someone else's post, or none) becomes the not-found page. */
export async function orNotFound<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}
