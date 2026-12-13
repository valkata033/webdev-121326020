CREATE TABLE "OAuthFlow" (
    "stateHash" TEXT NOT NULL,
    "verifier" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "sessionHash" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OAuthFlow_pkey" PRIMARY KEY ("stateHash")
);

CREATE TABLE "McpCredential" (
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "McpCredential_pkey" PRIMARY KEY ("tokenHash")
);

CREATE INDEX "OAuthFlow_expiresAt_idx" ON "OAuthFlow"("expiresAt");
CREATE UNIQUE INDEX "McpCredential_userId_key" ON "McpCredential"("userId");
CREATE UNIQUE INDEX "ExternalIdentity_provider_userId_key" ON "ExternalIdentity"("provider", "userId");

ALTER TABLE "McpCredential" ADD CONSTRAINT "McpCredential_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
