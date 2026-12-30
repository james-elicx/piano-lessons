import { Home } from "@/components/library/home";
import { pageAccount } from "@/lib/server/account";

export default async function Page() {
  return <Home account={await pageAccount()} />;
}
