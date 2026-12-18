import pathlib,sys,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
from desk18_python_sandbox import SandboxedStrategy,StrategyError
class Contract(unittest.TestCase):
 def test_local_indicator(self):
  f=SandboxedStrategy('def indicator(ctx):\n return mean(ctx["close"][-3:])','indicator')
  self.assertEqual(f.run({"close":[2,3,4,5]}),4)
 def test_complete_script(self):
  f=SandboxedStrategy('def strategy(ctx):\n total = 0\n for v in ctx["close"]:\n  total += v\n if total > 20:\n  return 1\n return 0','strategy')
  self.assertEqual(f.run({"close":[5,8,9]}),1)
 def test_bad_outputs_and_syntax(self):
  with self.assertRaisesRegex(StrategyError,'line 2'):
   SandboxedStrategy('def condition(ctx):\n return 2','condition').run({})
  with self.assertRaises(StrategyError):
   SandboxedStrategy('def strategy(ctx)\n return 1','strategy')
 def test_protected_io(self):
  for source in ['def strategy(ctx):\n import os\n return 1','def strategy(ctx):\n return ctx.clear()','def indicator(ctx):\n return open("abc")']:
   with self.assertRaises(StrategyError):
    SandboxedStrategy(source,source.split()[1].split('(')[0]).run({})
 def test_timeout_and_missing_input(self):
  with self.assertRaisesRegex(StrategyError,'budget'):
   SandboxedStrategy('def strategy(ctx):\n while True:\n  pass\n return 0','strategy').run({},max_steps=30)
  with self.assertRaisesRegex(StrategyError,'missing or out of range'):
   SandboxedStrategy('def indicator(ctx):\n return ctx["close"][0]','indicator').run({'close':[]})
if __name__=='__main__':unittest.main(verbosity=2)

