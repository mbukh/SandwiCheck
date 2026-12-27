import mongoose from 'mongoose';

const { Schema } = mongoose;

/** A login on one browser. */
export interface ISession {
  /** The hash of the id in the cookie, so that a leaked database opens no account. */
  _id: string;
  /** Who logged in. */
  userId: mongoose.Types.ObjectId;
  /** Set while a parent uses the app as this child. */
  childId?: mongoose.Types.ObjectId;
  createdAt: Date;
  expiresAt: Date;
}

export type SessionDocument = mongoose.HydratedDocument<ISession>;

const sessionSchema = new Schema<ISession>({
  _id: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  childId: { type: Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, required: true },
  // MongoDB deletes a session within about a minute after this time.
  expiresAt: { type: Date, required: true, expires: 0 },
});

const Session = mongoose.model<ISession>('Session', sessionSchema);

export default Session;
