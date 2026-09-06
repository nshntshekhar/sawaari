import { Body, Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtPayload, SavedPlace, User } from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { DomainError } from '../../common/errors/domain.error';
import { UpdateUserDto } from './dto/update-user.dto';
import { UserModel } from './dto/user.model';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'The signed-in user' })
  @ApiDataResponse(UserModel)
  async me(@CurrentUser() caller: JwtPayload): Promise<User> {
    return this.users.findOne(caller.sub);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update the signed-in user, including saved places' })
  @ApiDataResponse(UserModel)
  async updateMe(@CurrentUser() caller: JwtPayload, @Body() dto: UpdateUserDto): Promise<User> {
    return this.users.update(caller.sub, dto as never);
  }

  @Get('me/saved-places')
  @ApiOperation({ summary: 'Home and Work, for the shortcut chips' })
  async savedPlaces(@CurrentUser() caller: JwtPayload): Promise<SavedPlace[]> {
    return this.users.savedPlaces(caller.sub);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'One user',
    description: 'A rider may only read their own row; ops tooling uses the admin role.',
  })
  @ApiDataResponse(UserModel)
  async findOne(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() caller: JwtPayload,
  ): Promise<User> {
    if (caller.role !== 'admin' && caller.sub !== id) {
      throw DomainError.forbidden('You can only read your own profile');
    }
    return this.users.findOne(id);
  }
}
