export async function verifiedDns(
  hostname: string,
  records: { type: 'A' | 'AAAA' | 'CNAME'; value: string }[],
) {
  const values = await Promise.race([
    Promise.allSettled(
      [...new Set(records.map(({ type }) => type))].map(async (type) => ({
        type,
        answers: await Deno.resolveDns(hostname, type),
      })),
    ),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
  ]);
  if (!values) return null;
  const results = values.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  if (!results.length)
    return values.every(
      (result) => result.status === 'rejected' && result.reason?.name === 'NotFound',
    )
      ? false
      : null;
  const answered = results.filter(({ answers }) => answers.length > 0);
  return (
    answered.length > 0 &&
    answered.every(({ type, answers }) =>
      answers.every((answer) =>
        records.some(
          (record) =>
            record.type === type && answer.toLowerCase().replace(/\.$/, '') === record.value,
        ),
      ),
    )
  );
}
