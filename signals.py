def signal(report):
    # No execution or leverage recommendation without verified instrument and costs.
    return {"direction":"WSTRZYMAJ SIĘ","reason":"Brak zweryfikowanego instrumentu BTC/USDC z dźwignią, kosztów i skalibrowanego modelu.","capital_usdc":100,"leverage":10,"nominal_usdc":1000,"entry":None,"tp1":None,"tp2":None,"sl":None,"simulation":True}
