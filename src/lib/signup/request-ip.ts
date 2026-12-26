export function clientIpFromHeaders(headersList: {
  get(name: string): string | null;
}): string | undefined {
  return (
    headersList.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headersList.get("x-real-ip") ||
    undefined
  );
}
