import "dotenv/config";
// 1. Root layer config wrapper
import { definePrismaConfig } from "prisma/config";
// 2. Specialized target constructor wrapper
import {
  defineConfig as definePostgresConfig,
  prisma7Schema,
} from "@prisma/orm-postgres/config";

export default definePrismaConfig({
  orm: definePostgresConfig({
    // Read the existing Prisma 7 schema as the source contract.
    contract: prisma7Schema("prisma/schema.prisma"),
    db: {
      connection: process.env.DATABASE_URL || "",
    },
    migrations: {
      dir: "prisma/migrations",
    },
  }),
});