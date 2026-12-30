import { Home } from "@/components/library/home";
import { pageAccount } from "@/lib/server/account";
import { firstView } from "@/lib/server/home";

export default async function Page() {
  const account = await pageAccount();
  return <Home account={account} first={await firstView(account)} />;
}
