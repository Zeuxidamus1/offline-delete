// Pure check; inputs must come from server-verified Supabase Auth and DB.
export function namedOperatorGate({user,assurance,allowed}={}){
 return Boolean(user?.id&&user.email_confirmed_at&&!user.is_anonymous&&assurance?.currentLevel==="aal2"&&allowed===true);
}
