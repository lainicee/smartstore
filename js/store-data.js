(function (global) {
  const tableName = 'smartstore_store_state';

  function getClient() {
    if (!global.supabaseClient) {
      throw new Error('Supabase client library did not load.');
    }

    return global.supabaseClient;
  }

  function normalizeState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      throw new Error('Supabase returned an invalid store data record.');
    }

    const collections = ['products', 'transactions', 'movements', 'losses'];
    for (const collection of collections) {
      if (!Array.isArray(state[collection])) {
        throw new Error(`Supabase store data is missing the ${collection} list.`);
      }
    }

    return {
      products: state.products,
      transactions: state.transactions,
      movements: state.movements,
      losses: state.losses
    };
  }

  async function load(ownerId) {
    const { data, error } = await getClient()
      .from(tableName)
      .select('data, revision')
      .eq('owner_id', ownerId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!data) {
      return { state: null, revision: 0 };
    }

    const revision = Number(data.revision);
    if (!Number.isSafeInteger(revision) || revision < 0) {
      throw new Error('Supabase returned an invalid store data revision.');
    }

    return { state: normalizeState(data.data), revision };
  }

  async function save(expectedRevision, state) {
    const { data, error } = await getClient().rpc('smartstore_save_state', {
      p_expected_revision: expectedRevision,
      p_data: normalizeState(state)
    });

    if (error) {
      throw error;
    }

    const revision = Number(data);
    if (!Number.isSafeInteger(revision) || revision <= expectedRevision) {
      throw new Error('Supabase did not confirm the store data save.');
    }

    return revision;
  }

  global.smartStoreDataService = { load, save };
})(window);
