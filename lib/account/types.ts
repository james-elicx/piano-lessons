/** Who is signed in. */
export interface Account {
  id: string;
  email: string;
  /** May make scores public. */
  admin: boolean;
}
