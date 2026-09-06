import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UserModel {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'Rahul Kumar' }) fullName!: string;
  @ApiProperty({ example: '+919431012345' }) phone!: string;
  @ApiPropertyOptional() email!: string | null;
  @ApiProperty({ example: 'Patna' }) city!: string | null;
  @ApiProperty({ example: 'cash' }) defaultPaymentMethod!: string;
  @ApiProperty({ example: 5 }) ratingAverage!: number;
  @ApiProperty({ example: 12 }) totalTrips!: number;
  @ApiProperty({ example: 'active' }) status!: string;
}
