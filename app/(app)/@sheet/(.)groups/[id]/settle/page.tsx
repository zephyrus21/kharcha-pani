import { Settle } from "@/components/settle";

export default async function SettleSheet({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
}) {
  const { id } = await params;
  const { from, to } = await searchParams;
  return <Settle id={id} from={from} to={to} sheet />;
}
