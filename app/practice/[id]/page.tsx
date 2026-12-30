import { PracticePage } from "@/components/practice/practice-page";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PracticePage id={id} />;
}
