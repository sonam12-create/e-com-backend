import { CreateDateColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** uuid primary key + timestamps shared by every entity. */
export abstract class BaseModel {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** numeric columns come back from pg as strings; keep them as strings to avoid float drift. */
export const MONEY = { type: 'numeric', precision: 12, scale: 2 } as const;
