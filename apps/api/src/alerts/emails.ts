// The one place alerts reach into packages/emails. Once apps/api has a package.json that
// depends on @curbside/emails, change this path to "@curbside/emails".
export * from "../../../../packages/emails/src/index.ts";
