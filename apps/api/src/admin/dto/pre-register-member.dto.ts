import { IsEmail, IsIn, IsString, MaxLength } from 'class-validator';

const orgRoleValues = ['owner', 'admin', 'member'] as const;

export class PreRegisterMemberDto {
  @IsString()
  @MaxLength(320)
  @IsEmail()
  email!: string;

  @IsIn(orgRoleValues)
  role!: (typeof orgRoleValues)[number];
}
