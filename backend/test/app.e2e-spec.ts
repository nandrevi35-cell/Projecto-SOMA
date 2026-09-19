import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database.service';

describe('Health endpoint (e2e)', () => {
  let app: INestApplication;
  const database = {
    query: jest.fn().mockResolvedValue({ rows: [] }),
    getClient: jest.fn(),
  };

  beforeEach(async () => {
    database.query.mockClear();
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useValue(database)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('reports ready only after querying PostgreSQL', async () => {
    const response = await request(app.getHttpServer()).get('/health').expect(200);

    expect(response.body).toEqual(expect.objectContaining({ status: 'ok', db: 'up' }));
    expect(database.query).toHaveBeenCalledWith('SELECT 1');
  });

  it('reports unavailable when PostgreSQL cannot be queried', async () => {
    database.query.mockRejectedValueOnce(new Error('connection refused'));

    const response = await request(app.getHttpServer()).get('/health').expect(503);

    expect(response.body).toEqual({ status: 'error', db: 'down' });
  });
});
