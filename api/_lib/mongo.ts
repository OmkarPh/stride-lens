import { MongoClient, type Db, type Collection } from 'mongodb';
import type { ActivityDoc, UserAccountDoc, UserProfileDoc } from './types.js';

const DB_NAME = 'stridelens';

const globalForMongo = globalThis as typeof globalThis & {
  __stridelensMongoPromise?: Promise<MongoClient>;
  __stridelensIndexesReady?: boolean;
};

function getMongoUri(): string {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not set');
  }
  return uri;
}

export async function getMongoClient(): Promise<MongoClient> {
  if (!globalForMongo.__stridelensMongoPromise) {
    const client = new MongoClient(getMongoUri(), {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
    });
    globalForMongo.__stridelensMongoPromise = client.connect().catch((err) => {
      globalForMongo.__stridelensMongoPromise = undefined;
      throw err;
    });
  }
  return globalForMongo.__stridelensMongoPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  const db = client.db(DB_NAME);
  if (!globalForMongo.__stridelensIndexesReady) {
    await Promise.all([
      db.collection<ActivityDoc>('activities').createIndex({ userId: 1, startTime: -1 }),
      db.collection<ActivityDoc>('activities').createIndex({ userId: 1, sport: 1, startTime: -1 }),
      db.collection<ActivityDoc>('activities').createIndex({ userId: 1, dedupHash: 1 }),
      db.collection<ActivityDoc>('activities').createIndex({ userId: 1, updatedAt: 1 }),
      db.collection<UserAccountDoc>('users').createIndex({ syncTokenHash: 1 }, { unique: true }),
      db.collection<UserAccountDoc>('users').createIndex({ mcpTokenHash: 1 }, { unique: true }),
    ]);
    globalForMongo.__stridelensIndexesReady = true;
  }
  return db;
}

export async function getCollections(): Promise<{
  activities: Collection<ActivityDoc>;
  profiles: Collection<UserProfileDoc>;
  users: Collection<UserAccountDoc>;
}> {
  const db = await getDb();
  return {
    activities: db.collection<ActivityDoc>('activities'),
    profiles: db.collection<UserProfileDoc>('user_profile'),
    users: db.collection<UserAccountDoc>('users'),
  };
}
