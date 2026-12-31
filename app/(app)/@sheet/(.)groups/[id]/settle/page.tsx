import { Settle } from "@/components/settle";
import { Sheet } from "@/components/sheet";

export default async function SettleSheet({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
}) {
  const { id } = await params;
  const { from, to } = await searchParams;
  return (
    <Sheet label="Settle up">
      <Settle id={id} from={from} to={to} sheet />
    </Sheet>
  );
}
